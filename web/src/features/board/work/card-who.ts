// 一張卡只有一行「等誰」（舊版 cardWho／flowSay）。輪到你藍字、卡住紅字
import { NOTE_TYPE, cardColumn, isClosedStatus } from '../../../shared/cards/logic.ts';
import type { Card, CardFlowSummary, ParticipantRef } from '../../../shared/cards/types.ts';

export interface WhoContext {
  meId: string;
  /** 取現在的名字（卡上存的可能是舊名） */
  nameOf: (p: ParticipantRef) => string;
  L: (zh: string, en: string) => string;
}
export interface Who {
  text: string;
  cls?: '' | 'me' | 'bad' | 'paused';
  p?: ParticipantRef | null;
  title?: string;
}

const FLOW_ITEMS: Record<string, [string, string]> = {
  sha: ['版本（SHA）', 'Version (SHA)'],
  diff: ['程式比較', 'Code diff'],
  tests: ['測試報告＋受測版本', 'Test report and tested version'],
  req: ['確認過的需求', 'Confirmed request'],
  spec: ['規格文件', 'Spec document'],
  link: ['連結', 'Link'],
};
const APPROVE: Record<string, [string, string]> = {
  review: ['審查', 'review'],
  answer: ['回答', 'answer'],
  confirm: ['確認', 'confirm'],
};
const monthDay = (iso: string) => {
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()}`;
};

type FlowText = ReturnType<typeof flowWords>;
function flowWords(f: CardFlowSummary, { meId, nameOf, L }: WhoContext) {
  const en = !!L('', '1');
  const waits = f.waits ?? [];
  const mine = waits.some(r => r.participantId === meId);
  const at = (r: ParticipantRef) => '@' + nameOf(r);
  const many = waits.length > 2 ? L(` 等 ${waits.length} 人`, ` +${waits.length - 2}`) : '';
  const who = mine
    ? L('你', 'you')
    : waits.length
      ? waits.slice(0, 2).map(at).join(L('、', ', ')) + many
      : f.role
        ? '@' + f.role
        : L('人', 'someone');
  return {
    waits,
    mine,
    at,
    who,
    quote: (text?: string) => (text ? L(`「${text}」`, ` "${text}"`) : ''),
    need: (zh: string, eng: string) =>
      en
        ? mine
          ? `your turn to ${eng}`
          : `waiting for ${who} to ${eng}`
        : mine
          ? `等你${zh}`
          : `等 ${who} ${zh}`,
    /** 進行中：不是在等 */
    is: (zh: string, eng: string) => (en ? `${who} ${eng}` : (mine ? '你' : `${who} `) + zh),
    why: (text?: string) => (text ? L('：', ': ') + text : ''),
  };
}

interface Phrase {
  text: string;
  cls?: Who['cls'];
  p?: ParticipantRef | null;
  me?: boolean;
}

/** 不在等人操作的狀態：暫停、停掉、等別張卡、自動步驟、卡住 */
function flowState(card: Card, f: CardFlowSummary, w: FlowText, ctx: WhoContext): Phrase | null {
  const { L } = ctx;
  const { mine, need, quote, why, is } = w;
  const red = (text: string): Phrase => ({
    p: card.owner,
    cls: 'bad',
    text: L('卡住：', 'Blocked: ') + text,
  });
  const reason = f.reason ? L(`（${f.reason}）`, ` (${f.reason})`) : '';
  switch (f.kind) {
    case 'paused':
      return { p: card.owner, cls: 'paused', text: L('已暫停', 'Paused') };
    case 'stopped':
      return { p: card.owner, cls: 'bad', text: L('已停掉', 'Stopped') + reason };
    case 'upstream':
      return { me: mine, text: need(`決定上游 ${f.card} 的改版`, `decide on the change in ${f.card}`) };
    case 'stageWait':
      return { text: L(`等下一段：${f.card} 結案`, `Waiting for ${f.card} to close`) };
    case 'collecting':
      return { text: L('收集中', 'Collecting') };
    case 'autoOffline':
      return red(
        L(`電腦「${f.launcher || ''}」離線，等它上線跑`, `waiting for the computer ${f.launcher || ''}`),
      );
    case 'autoRunning':
      return {
        text:
          f.act === 'script'
            ? L('腳本在跑', 'script running')
            : f.act === 'trigger'
              ? L('等外面觸發', 'waiting for an outside trigger')
              : L('等 API 結果', 'waiting for the API'),
      };
    case 'held':
      return { p: card.owner, cls: 'bad', text: L('先擋著', 'On hold') + reason };
    case 'missing':
      return red(
        L('少了', 'missing ') +
          (f.items ?? [])
            .map(i =>
              quote(
                i.label || (FLOW_ITEMS[i.key ?? ''] ? L(...FLOW_ITEMS[i.key!]!) : String(i.key || '')),
              ).trim(),
            )
            .join(L('、', ', ')),
      );
    case 'external':
      return red(L('等外部', 'waiting on something external') + why(f.reason));
    case 'redo': {
      const max = f.max ? [`，最多 ${f.max} 次`, ` of ${f.max}`] : ['', ''];
      return {
        me: mine,
        text:
          is('重做', 'redoing') + L(`（退回第 ${f.round} 次${max[0]}）`, ` (sent back ${f.round}${max[1]})`),
      };
    }
    default:
      return null;
  }
}

/** 等某人做某件事 */
function flowAsk(f: CardFlowSummary, w: FlowText, ctx: WhoContext): Phrase {
  const { L, nameOf } = ctx;
  const { mine, need, quote, waits, is } = w;
  const me = mine;
  switch (f.kind) {
    case 'choose':
      return { me, text: need('選' + quote(f.item), 'choose' + quote(f.item)) };
    case 'autoFailed':
      return {
        me,
        cls: mine ? '' : 'bad',
        text: L('自動執行失敗，', 'it failed; ') + need('決定', 'decide'),
      };
    case 'overLimit': {
      const limit = !f.max
        ? ''
        : f.act === 'ask'
          ? L(`問了 ${f.max} 輪已到上限，`, `asked ${f.max} rounds, limit reached; `)
          : L(`退回 ${f.max} 次已到上限，`, `sent back ${f.max} times, limit reached; `);
      return { me, text: limit + need('決定', 'decide') };
    }
    case 'tick':
      return f.act === 'noJudge'
        ? { me, text: need('決定' + quote(f.item), 'decide' + quote(f.item)) }
        : { me, text: need('勾' + quote(f.item), 'tick' + quote(f.item)) };
    case 'approve': {
      const approveText = need(...(APPROVE[f.act ?? ''] ?? (['同意', 'sign off'] as [string, string])));
      const doers = (f.doers ?? []).filter(d => !waits.some(wt => wt.participantId === d.participantId));
      if (doers.length) {
        const whoDoing = doers.map(nameOf).join(L('、', ', '));
        return { me, text: L(`${whoDoing} 在做 · ${approveText}`, `${whoDoing} on it · ${approveText}`) };
      }
      return { me, text: approveText };
    }
    case 'aiJudging': {
      const names = waits.map(nameOf);
      const review = f.act === 'review';
      return {
        text: L(
          `等 ${names.join('、') || 'AI'} ${review ? '審查' : '判'}${quote(f.item)}`,
          `waiting for ${names.join(', ') || 'an AI'} to ${review ? 'review' : 'judge'}${quote(f.item)}`,
        ),
      };
    }
    case 'notStarted':
      return { me, text: need('開始', 'start') };
  }
  if (f.act === 'selfCheck')
    return { me, text: need('自己確認' + quote(f.item), 'self-confirm' + quote(f.item)) };
  if (f.act === 'sendReview') return { me, text: need('送審', 'request the review') };
  if (f.act === 'askApproval') return { me, text: need('請人同意', 'ask for approval') };
  return { text: waits.length ? is('在做', 'is on it') : need('接手', 'take it') };
}

/** 開了新版流程的卡：「步驟：等 @誰 做什麼」 */
function flowSay(card: Card, f: CardFlowSummary, ctx: WhoContext): Who {
  const { L, meId } = ctx;
  const w = flowWords(f, ctx);
  if (f.kind === 'done') {
    const by = f.doneBy ? (f.doneBy.participantId === meId ? L('你', 'you') : w.at(f.doneBy)) : '';
    const act = f.act === 'agree' ? L('同意', 'signed off') : L('完成', 'completed');
    const when = f.doneAt ? ' ' + monthDay(f.doneAt) : '';
    return { p: f.doneBy, text: L('走完', 'Finished') + (by ? ` · ${by} ${act}${when}` : '') };
  }
  if (f.kind === 'manualWaiting')
    return { p: f.owner, text: L('等人工通知負責人', 'Waiting for someone to notify the assignee') };
  if (f.kind === 'manualStatus') return { text: L('人工改狀態', 'Status set manually') };
  const s = flowState(card, f, w, ctx) ?? flowAsk(f, w, ctx);
  const head =
    f.kind === 'choose' ? L('決策點：', 'Decision: ') : f.stepName ? f.stepName + L('：', ': ') : '';
  const more = f.more ? L(`（另有 ${f.more} 步）`, ` (+${f.more} more)`) : '';
  return {
    p: s.p || (w.mine ? w.waits.find(r => r.participantId === meId) : w.waits[0]) || card.owner,
    cls: s.cls || (s.me ? 'me' : ''),
    text: head + s.text + more,
  };
}

/** 等確認：決策卡等決定、其他等驗收 */
function reviewWho(c: Card, { meId, L }: WhoContext): Who {
  const wait = c.waitFor;
  const decision = c.type === '決策';
  const who = decision ? wait || c.decision?.decider : wait || (c.status === '待確認' ? c.owner : null);
  const act: [string, string] = !decision
    ? ['驗收', 'review']
    : wait && wait.participantId !== c.decision?.decider?.participantId
      ? ['補充', 'details']
      : ['決定', 'decision'];
  if (!who) return { text: L('等人' + act[0], `Needs ${act[1]}`) };
  return who.participantId === meId
    ? { p: who, cls: 'me', text: L(`等你${act[0]}`, `Your ${act[1]}`) }
    : { p: who, text: L(`等 ${who.name} ${act[0]}`, `${who.name}: ${act[1]}`) };
}

export function cardWho(c: Card, ctx: WhoContext): Who {
  const { L, meId } = ctx;
  if (c.flow && c.status !== '已封存') return flowSay(c, c.flow, ctx);
  const column = cardColumn(c);
  const wait = c.waitFor;
  const me = wait?.participantId === meId;
  if (column === '受阻') {
    const need = wait ? (me ? L('等你', 'needs you') : L(`等 ${wait.name}`, `needs ${wait.name}`)) : '';
    const why = [need, c.blocker].filter(Boolean).join(L('，', ', ')) || L('沒寫原因', 'no reason given');
    return { p: c.owner, cls: 'bad', text: L('卡住：', 'Blocked: ') + why };
  }
  if (column === '待確認' && c.type !== NOTE_TYPE) return reviewWho(c, ctx);
  if (!isClosedStatus(column)) {
    if (wait)
      return me
        ? { p: wait, cls: 'me', text: L('等你回覆', 'Your reply') }
        : { p: wait, text: L(`等 ${wait.name}`, `Waiting on ${wait.name}`) };
    const before = c.linkSum?.waiting ?? []; // 前置卡還沒做完
    if (before.length)
      return {
        p: c.owner,
        text:
          before.length === 1
            ? L(`等 ${before[0]} 做完`, `After ${before[0]}`)
            : L(`等 ${before.length} 張卡做完`, `After ${before.length} cards`),
        title: before.join('、'),
      };
  }
  return c.owner ? { p: c.owner, text: c.owner.name } : { text: L('還沒有人接', 'Unassigned') };
}
