// 連線與腳本的固定字詞與清單上的推算（照舊版 flow-automation.js）
import { L, t } from '../../../../shared/i18n';
import type { ConnKind, FlowConnection, SendEvent, UsageFlow } from './types';

export const FIELDS = ['card', 'step', 'event', 'status', 'link', 'at', 'title', 'owner', 'doer', 'message'];
export const DEF_FIELDS = ['card', 'step', 'event', 'status', 'link', 'at'];
export const EVS: SendEvent[] = ['start', 'done', 'back', 'stuck'];

export const keptNote = () =>
  L(
    '網址含金鑰，存了就不再顯示；留空沿用原本的，要換才貼新的。',
    'The URL contains a key, so it is not shown after saving. Leave blank to keep it; paste a new one only to change it.',
  );

const events = (): Record<string, string> => ({
  start: L('開始', 'starts'),
  done: L('做完', 'done'),
  back: L('被退回', 'sent back'),
  stuck: L('卡住', 'stuck'),
});
export const evText = (ev: string) => events()[ev] ?? ev;

export const fieldText = (field: string) =>
  (
    ({
      card: L('卡號', 'Card'),
      step: L('步驟', 'Step'),
      event: L('事件', 'Event'),
      status: L('狀態', 'Status'),
      link: L('卡片連結', 'Card link'),
      at: L('時間', 'Time'),
      title: L('標題', 'Title'),
      owner: L('負責人', 'Owner'),
      doer: L('誰做的', 'Done by'),
      message: L('訊息內文', 'Message text'),
    }) as Record<string, string>
  )[field] ?? field;

export const authText = (): Record<string, string> => ({
  none: L('不用', 'None'),
  bearer: L('金鑰', 'Key'),
  basic: L('帳號密碼', 'User + password'),
  header: L('自訂標頭', 'Custom header'),
  hmac: L('簽章 HMAC', 'HMAC signature'),
});

export const eventName = (key: string): string =>
  (
    ({
      'card.created': L('卡片建立', 'Card created'),
      'card.status': L('卡片改狀態', 'Card status changed'),
      'card.owner': L('卡片換負責人', 'Card reassigned'),
      'card.closed': L('卡片結案', 'Card closed'),
      'message.ask': '[需確認]', // i18n-ok：協定標籤不翻
      'message.blocked': '[受阻]', // i18n-ok
      'review.request': L('送審', 'Review requested'),
      'review.pass': L('審查通過', 'Review passed'),
      'review.changes': L('審查退回', 'Changes requested'),
      callback: L('收到外部回報', 'External callback'),
      test: L('測試', 'Test'),
      run: L('執行', 'Run'),
    }) as Record<string, string>
  )[key] ?? evText(key);

export const purposeText = (kind: ConnKind) =>
  ({
    notify: L('送通知', 'Send notifications'),
    act: L('請它做事', 'Run an action'),
    any: L('都可以', 'Either'),
  })[kind];

export const kindText = (c: FlowConnection) =>
  c.kind === 'act'
    ? L('請它做事', 'Does work')
    : c.kind === 'notify'
      ? L('送通知', 'Notifications')
      : L('送通知／請它做事', 'Notifications / work');

export const shownUrl = (c: FlowConnection) => c.urlHint || c.host || '';

export interface Usage {
  short: string;
  full: string;
  auto?: boolean;
  flowId?: string;
  stepId?: string;
}

export const stepName = (flows: UsageFlow[], id: string, flow?: string) => {
  for (const f of flows)
    if (!flow || f.id === flow) {
      const s = f.steps.find(x => x.id === id);
      if (s) return s.name;
    }
  return L('（已刪掉的步驟）', '(deleted step)');
};

/** 什麼時候用：連線勾的事件＋流程步驟上指到它的通知；請它做事＝哪幾步交給它 */
export function usesOf(c: FlowConnection, flows: UsageFlow[]): Usage[] {
  const out: Usage[] = (c.subscriptions ?? []).map(e => ({ short: eventName(e), full: eventName(e) }));
  for (const e of c.events ?? []) {
    const name = e.step === '*' ? L('任何一步', 'Any step') : stepName(flows, e.step, e.flow);
    const flowName = e.flow ? `${flows.find(f => f.id === e.flow)?.name || ''} › ` : '';
    out.push({
      short: `${name} ${evText(e.ev)}`,
      full: `${flowName}${name} ${evText(e.ev)}`,
      ...(e.step !== '*' && e.flow ? { flowId: e.flow, stepId: e.step } : {}),
    });
  }
  for (const f of flows)
    for (const s of f.steps) {
      for (const h of s.hooks ?? [])
        if (h.to?.kind === 'conn' && h.to.id === c.id) {
          const evLabel = s.kind === 'decision' && h.ev === 'done' ? L('決定後', 'decided') : evText(h.ev);
          out.push({
            short: `${s.name} ${evLabel}`,
            full: `${f.name} › ${s.name} ${evLabel}`,
            flowId: f.id,
            stepId: s.id,
          });
        }
      if (s.auto?.type === 'api' && s.auto.conn === c.id)
        out.push({
          short: s.name,
          full: `${f.name} › ${s.name}${L('（自動步驟）', ' (automatic step)')}`,
          auto: true,
          flowId: f.id,
          stepId: s.id,
        });
    }
  return out;
}

const two = (n: number) => String(n).padStart(2, '0');
export const fmtTime = (iso: string | number) => {
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()} ${two(d.getHours())}:${two(d.getMinutes())}`;
};
const ago = (iso: string) => {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  return m < 1 ? t('剛剛') : m < 60 ? L(`${m} 分鐘前`, `${m} min ago`) : fmtTime(iso);
};

export function statusOf(c: FlowConnection, canManage: boolean) {
  if (!c.enabled) {
    const p = c.paused;
    const day = fmtTime(p?.at ?? '').split(' ')[0];
    const sub = !p
      ? ''
      : p.auto
        ? L('一直失敗，自動暫停', 'Kept failing; paused automatically')
        : L(`${p.by} ${day} 關的`, `Paused by ${p.by} on ${day}`);
    return { cls: 'off', main: L('已暫停', 'Paused'), sub };
  }
  const s = c.status ?? { state: 'new' as const };
  if (s.state === 'new') return { cls: 'new', main: L('還沒送過', 'Not used yet'), sub: '' };
  if (s.state === 'fail')
    return {
      cls: 'fail',
      main: L('送不出去', 'Failing'),
      sub: canManage ? `${ago(s.at ?? '')} · ${s.error || ''}` : L('已通知管理員', 'The admins were told'),
    };
  return {
    cls: 'ok',
    main: L('正常', 'OK'),
    sub: `${ago(s.at ?? '')} · ${L(`今天 ${s.today || 0} 則`, `${s.today || 0} today`)}`,
  };
}

export const hostOf = (url: string) => {
  try {
    return new URL(url.trim()).host;
  } catch {
    return '';
  }
};
export const isHttp = (url: string) => /^\s*http:/i.test(url);
