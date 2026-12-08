import { autoAiName, errorField, nextProjects } from './form-logic.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { failRow } from './fail-row.ts';
import { aiRow } from './row-state.ts';
import { mergeAis } from './merge.ts';
import type { MyAi, RowContext } from './types.ts';

const now = Date.parse('2026-12-05T12:00:00Z');
const ago = (min: number) => new Date(now - min * 60_000).toISOString();
const c: RowContext = {
  now,
  L: zh => zh,
  when: () => '今天 12:00',
  tool: 'claude',
  closedTool: '',
  copiedAt: 0,
};
const ai = (extra: Partial<MyAi> = {}): MyAi => ({
  participantId: 'p_1',
  name: 'PG',
  status: 'active',
  openedAt: 0,
  ...extra,
});
const brief = (a: MyAi) => {
  const r = aiRow(a, c);
  return [r.dot, r.text, r.btn?.[0] ?? null];
};

test('停用、過期、還沒接上、在線', () => {
  assert.deepEqual(brief(ai({ status: 'disabled' })), ['off', '已停用', 'enable']);
  assert.deepEqual(brief(ai({ expiresAt: ago(1) })), ['bad', 'Token 已過期，連不上', 'reissue']);
  assert.deepEqual(brief(ai()), ['off', '還沒接上', 'local-launch']);
  assert.deepEqual(brief(ai({ lastSeenAt: ago(1) })), ['on', '在線', 'force-stop']);
});

test('啟動器開的視窗：做事中可停止；超過 2 分鐘沒收完可再等', () => {
  const window = { online: true, canStop: true, launcherName: '筆電' };
  assert.deepEqual(brief(ai({ lastSeenAt: ago(1), working: '寫測試', launcher: { window } })), [
    'on',
    '做事中',
    'stop',
  ]);
  const late = { ...window, stopping: true, until: ago(1) };
  assert.equal(aiRow(ai({ launcher: { window: late } }), c).btn?.[0], 'stop-wait');
});

test('啟動失敗的原因翻成白話', () => {
  const r = aiRow(ai({ launchError: 'folder missing', launcher: { folder: 'D:/x' } }), c);
  assert.equal(r.text, '找不到資料夾 D:/x');
  assert.equal(r.btn?.[0], 'local-change');
});

test('活著的前景提示切換到原視窗', () => {
  const r = aiRow(
    ai({ launchError: 'window_still_open', launcher: { folder: 'D:/x', window: { online: true } } }),
    c,
  );
  assert.equal(r.text, '這隻 AI 的視窗確實還開著');
  assert.match(r.sub || '', /D:\/x.*請切過去用/);
});

test('啟動器自動更新失敗要提示更新（725）', () => {
  const r = aiRow(
    ai({ launcher: { registered: true, launcherOnline: true, upgradeFailure: { error: 'x' } } }),
    c,
  );
  assert.equal(r.text, '啟動器自動更新失敗');
  assert.equal(r.btn?.[0], 'how-update');
});

test('進度畫面的失敗：視窗還開著、電腦端拒絕各有白話原因', () => {
  const a = ai({ launcher: { folder: 'D:/x', launcherName: 'Alan-PC' } });
  assert.equal(failRow(a, 'window_still_open', c).text, '這隻 AI 的視窗確實還開著');
  assert.equal(failRow(a, 'consent_denied', c).text, '你在 Alan-PC 上拒絕了');
  assert.equal(failRow(a, 'dialog_unavailable', c).dot, 'bad');
});

test('失敗列使用最新狀態及該次電腦名稱', () => {
  const item = ai();
  const base = {
    ais: {},
    launchers: [],
    logs: [
      {
        id: 'job',
        aiId: item.participantId,
        status: 'timeout',
        detail: 'consent_denied',
        launcherName: 'Alan-PC',
      },
    ],
  };
  const timedOut = mergeAis([item], base, false)[0];
  assert.equal(timedOut.launchError, 'confirmation_timeout');
  assert.match(aiRow(timedOut, c).text, /^Alan-PC/);
  assert.notEqual(aiRow(timedOut, c).text, '你在 Alan-PC 上拒絕了');
  const noDesktop = mergeAis(
    [item],
    { ...base, logs: [{ ...base.logs[0], status: 'refused', detail: 'dialog_unavailable' }] },
    false,
  )[0];
  assert.match(aiRow(noDesktop, c).text, /^Alan-PC/);
  assert.match(failRow(noDesktop, 'dialog_unavailable', { ...c, L: (_zh, en) => en }).text, /^Alan-PC/);
});

test('視窗剛開、AI 還沒連上：倒數等待', () => {
  const window = { online: true, canStop: true };
  const waiting = aiRow(ai({ openedAt: now - 60_000, launcher: { window } }), c);
  assert.equal(waiting.text, '視窗開了，等 AI 連上…');
  assert.equal(waiting.since, now - 60_000);
});

test('新增 AI：自動名稱、錯誤對欄位、專案有沒有變', () => {
  assert.equal(
    autoAiName({ key: 'PG', option: '', role: '', suffix: '程式開發助手' }, '阿明', false),
    '阿明的程式開發助手',
  );
  assert.equal(autoAiName(undefined, '管理員', true), 'Admin-AI');
  assert.equal(errorField('名稱已被使用', undefined, []), 'name');
  assert.equal(errorField('「主要職責」太長', undefined, [{ key: 'duties', label: '主要職責' }]), 'duties');
  assert.deepEqual(nextProjects(['a', 'x'], ['a'], ['a', 'b']), { next: ['a', 'x'], changed: false });
});
