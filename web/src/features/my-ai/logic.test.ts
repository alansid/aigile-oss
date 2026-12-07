import { autoAiName, errorField, nextProjects } from './form-logic.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aiRow } from './row-state.ts';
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
  assert.deepEqual(brief(ai()), ['off', '還沒接上', 'conn']);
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
