// 「要你處理」只有一個來源：側欄數字、分頁標題、各專案件數、總覽清單都從這裡算（舊版 todoItems／todoByView）
import { NOTE_TYPE } from '../cards/logic.ts';
import type { Card, Suggestion } from '../cards/types.ts';
import type { Notice, TeamDecision, TodoInput, TodoItem } from './types.ts';

/** 介面文字的翻譯函式由呼叫端給（單元測試給原文） */
export type Tr = (text: string) => string;

export const oneLine = (text: string, n: number) => {
  const x = text.replace(/\s+/g, ' ').trim();
  return x.length > n ? x.slice(0, n) + '…' : x;
};

export function cardTitle(c: Pick<Card, 'title'>, projects: { id: string; name: string }[]) {
  const t = c.title || '';
  const m = /^\s*【[^】\n]{1,20}】\s*/.exec(t) || /^\s*\[([^\]\n]{1,20})\]\s*/.exec(t);
  const strip = m && (m[0].includes('【') || projects.some(p => p.id === m[1] || p.name === m[1]));
  return strip ? t.slice(m[0].length) || t : t;
}

const CARD_REF = /\b(?:C-\d{3,}|[A-Z]{2,5}-\d+)\b/g;
/** 文字裡提到的卡（舊 C-xxx 換成專案卡號） */
export function cardRefsIn(text: string, cards: ReadonlyMap<string, Card>, codes: string[]): string[] {
  const found = (text.match(CARD_REF) ?? []).filter(
    ref => /^C-\d{3,}$/.test(ref) || cards.has(ref) || codes.includes(ref.split('-')[0]!),
  );
  const legacy = (id: string) =>
    /^C-\d+$/.test(id) ? ([...cards.values()].find(c => c.legacyId === id)?.cardId ?? id) : id;
  return [...new Set(found.map(legacy))];
}

export const decidingMe = (c: Card, meId: string) =>
  c.type === '決策' &&
  c.status === '待確認' &&
  !c.decision?.result &&
  c.decision?.decider?.participantId === meId &&
  (!c.waitFor || c.waitFor.participantId === meId);

export const verifyingMe = (c: Card, meId: string, isHuman: boolean) =>
  !c.flow &&
  c.status === '待確認' &&
  c.type !== '決策' &&
  c.type !== NOTE_TYPE &&
  isHuman &&
  (c.waitFor?.participantId === meId || (!c.waitFor && c.owner?.participantId === meId));

// 平台通知（系統私訊）與叫 AI 同步技能的指令，人類看到的預覽改一句白話、不露指令與網址
const DM_GIST: [RegExp, (m: RegExpExecArray) => string][] = [
  [/^\[技能同步\]/, () => '已請 AI 同步技能，結果會自動顯示在同步清單'],
  [
    /^🧩 技能有新版：.*?「(.+?)」第 (\d+) 版(（含腳本)?.*?你有 (\d+) 隻 AI 會用到/,
    m => `技能「${m[1]}」有第 ${m[2]} 版${m[3] ? '（含腳本，要你允許）' : ''}，${m[4]} 隻 AI 要同步`,
  ],
  [
    /^🧩 技能庫下架：.*?「(.+?)」，你有 (\d+) 隻 AI 裝過/,
    m => `技能「${m[1]}」已下架，同步後從 ${m[2]} 隻 AI 移除`,
  ],
  [/^⚠ (.+?) 同步技能失敗：(.*?)(?:。同步清單：|$)/, m => `⚠ ${m[1]} 同步技能失敗：${m[2]}`],
];
const noUrl = (text: string) =>
  text
    .replace(/https?:\/\/\S+/g, '')
    .replace(/node \.aigile\/\S+[^。]*/g, '')
    .replace(/[：:，]\s*(?=[。]|$)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
export function dmGist(text: string, system: boolean, tr: Tr) {
  for (const [re, f] of DM_GIST) {
    const m = re.exec(text);
    if (m) return noUrl(tr(f(m)));
  }
  return system ? noUrl(text) : text;
}

export interface NoticeGroup {
  list: Notice[];
  last: Notice;
}
/** 同一專案、同一位的私訊通知合併成一列；平台通知只合併同一類 */
export function dmGroups(notices: Notice[], tr: Tr): NoticeGroup[] {
  const groups = new Map<string, NoticeGroup>();
  for (const n of notices) {
    const kind = n.sender.system ? 's:' + dmGist(n.preview ?? '', true, tr).replace(/\d+/g, '#') : 'a';
    const k = `${n.project ?? ''}|${n.sender.participantId}|${kind}`;
    const g = groups.get(k);
    if (!g) groups.set(k, { list: [n], last: n });
    else {
      g.list.push(n);
      // 伺服器照新到舊給（created_at DESC, rowid DESC），同一毫秒連發時先出現的才是最新的；>= 會換成較舊那則
      if (String(n.createdAt) > String(g.last.createdAt)) g.last = n;
    }
  }
  return [...groups.values()];
}

type Ctx = Pick<TodoInput, 'meId' | 'isHuman' | 'projectCodes' | 'texts' | 'answered' | 'team'> & {
  cards: ReadonlyMap<string, Card>;
};
export const todoContext = (input: TodoInput): Ctx => ({
  ...input,
  cards: new Map(input.cards.map(c => [c.cardId, c])),
});

/** [需確認] 訊息提到「正在等我決定（或我擱著）的決策卡」→ 以決策卡為準 */
export function cardOfConfirm(messageId: string, title: string, ctx: Ctx) {
  const text = ctx.texts.get(messageId) || title;
  for (const id of cardRefsIn(text, ctx.cards, ctx.projectCodes)) {
    const c = ctx.cards.get(id);
    if (
      c &&
      (decidingMe(c, ctx.meId) || (c.decision?.deferred && c.decision.decider?.participantId === ctx.meId))
    )
      return c;
  }
  return null;
}
const unanswered = (d: TeamDecision, ctx: Ctx) => !(d.messageId && ctx.answered.has(d.messageId));
/** 團隊狀態裡等我決定的 */
export const myDecisions = (ctx: Ctx) =>
  (ctx.team?.decisions ?? []).filter(
    d =>
      ((!d.cardId && !cardOfConfirm(d.messageId, d.title ?? '', ctx)) || d.deciderId === ctx.meId) &&
      unanswered(d, ctx),
  );
/** 沒開成卡的 [需確認] 訊息 */
export const legacyConfirms = (ctx: Ctx) =>
  (ctx.team?.decisions ?? []).filter(
    d => !d.cardId && !cardOfConfirm(d.messageId, d.title ?? '', ctx) && unanswered(d, ctx),
  );

/** 「要你回覆」：只看通知；[需確認]、交接、等你驗收／決定的卡已在別區 */
export function askNotices(notices: Notice[], ctx: Ctx): Notice[] {
  const dup = new Set(legacyConfirms(ctx).map(d => d.messageId));
  const elsewhere = (n: Notice) => {
    const first = cardRefsIn(n.preview ?? '', ctx.cards, ctx.projectCodes)[0];
    return [...(n.cardIds ?? []), first].some(id => {
      const c = id ? ctx.cards.get(id) : undefined;
      return !!c && (verifyingMe(c, ctx.meId, ctx.isHuman) || decidingMe(c, ctx.meId));
    });
  };
  return notices.filter(
    n =>
      !n.dm &&
      n.ask === true &&
      !ctx.answered.has(n.messageId) &&
      !dup.has(n.messageId) &&
      !/^\s*\[(需確認|交接)\]/.test(n.preview ?? '') &&
      !cardOfConfirm(n.messageId, n.preview ?? '', ctx) &&
      !elsewhere(n),
  );
}

export const flowKey = (x: { id?: string; cardId?: string; stepId?: string; actionId?: string }) =>
  x.id || [x.cardId, x.stepId, x.actionId].filter(Boolean).join('/');

export function suggestionTitle(g: Suggestion, tr: Tr) {
  return g.kind === 'create'
    ? tr(`建立卡片「${g.create?.title ?? ''}」`)
    : tr(`${g.card?.cardId ?? ''} 改為「${g.to}」`);
}

export function todoItems(input: TodoInput, tr: Tr): TodoItem[] {
  const ctx = todoContext(input);
  const items: TodoItem[] = [];
  const title = (c: Card) => cardTitle(c, input.projects);
  for (const d of input.team ? myDecisions(ctx) : []) {
    if (input.cardsLoaded && d.cardId) continue;
    items.push({
      p: d.project || null,
      kind: d.cardId ? '決策' : '需確認',
      title: d.title || tr('（無標題）'),
      key: d.cardId ? 'c:' + d.cardId : 'm:' + d.messageId,
      ...(d.cardId ? {} : { mid: d.messageId }),
    });
  }
  if (input.cardsLoaded)
    for (const c of input.cards)
      if (decidingMe(c, input.meId))
        items.push({
          p: c.project || null,
          kind: '決策',
          title: c.decision?.question || title(c) || tr('（無標題）'),
          key: 'c:' + c.cardId,
        });
  for (const g of input.suggestions)
    items.push({
      p: g.project || null,
      kind: '建議',
      title: suggestionTitle(g, tr),
      key: 's:' + g.suggestionId,
    });
  for (const c of input.cards)
    if (
      c.status !== '已封存' &&
      c.flow?.kind === 'approve' &&
      c.flow.waits?.some(w => w.participantId === input.meId)
    )
      items.push({
        p: c.project || null,
        kind: '核准',
        title: `${c.key || c.cardId} ${title(c)}${c.flow.stepName ? ` · ${c.flow.stepName}` : ''}`,
        key: `f:fa:${c.cardId}:${c.flow.stepId || ''}`,
      });
  for (const c of input.cards)
    if (verifyingMe(c, input.meId, input.isHuman))
      items.push({
        p: c.project || null,
        kind: '驗收',
        title: `${c.key || c.cardId} ${title(c)}`,
        key: 'v:' + c.cardId,
      });
  for (const n of askNotices(input.notices, ctx))
    items.push({
      p: n.project ?? null,
      kind: '回覆',
      title: `${n.sender.name || ''}：${oneLine(String(n.preview || ''), 60)}`,
      key: 'n:' + n.notificationId,
      mid: n.messageId,
    });
  for (const { list, last: n } of dmGroups(
    input.notices.filter(x => x.dm),
    tr,
  )) {
    const head = n.sender.system
      ? tr(`平台通知：${oneLine(dmGist(n.preview ?? '', true, tr), 60)}`)
      : tr(`${n.sender.name || ''} 回你了`);
    items.push({
      p: n.project ?? null,
      kind: n.sender.system ? '通知' : '私訊',
      title: head + (list.length > 1 ? tr(`（${list.length} 則）`) : ''),
      key: 'n:' + n.notificationId,
    });
  }
  const inMine = (p: string) => (input.mine.includes(p) ? p : null);
  for (const j of input.joins.filter(j => input.dueForMe(j.project, j.createdAt)))
    items.push({
      p: inMine(j.project),
      kind: '申請',
      title: tr(`${j.name} 申請加入${j.projectName}`),
      key: 'j:' + j.id,
    });
  for (const x of input.reviews)
    items.push({
      p: x.project || null,
      kind: '審查',
      title: tr(`請你審查：${x.cardId} ${x.title}`),
      key: 'r:' + x.cardId,
    });
  for (const k of input.skillReviews.filter(k => input.dueForMe(k.project, k.uploadedAt)))
    items.push({
      p: inMine(k.project),
      kind: '核准',
      title: tr(`技能待核准：${k.name} v${k.version}`),
      key: 'k:' + k.skillId,
    });
  const flowProject = (project: string) =>
    input.projects.find(p => p.id === project || p.name === project)?.id ?? null;
  const { qa, late, delegated } = input.flow;
  for (const x of [...qa, ...late, ...delegated])
    items.push({ p: flowProject(x.project), kind: '流程', title: x.title || '', key: 'f:' + flowKey(x) });
  return items.filter(x => !x.p || input.mine.includes(x.p));
}

export const inView = (p: string | null | undefined, view: string) =>
  view === 'hub' || (view === 'cross' ? !p : p === view);

/** 各檢視件數；hub＝全部（含待審建案申請） */
export function todoByView(items: TodoItem[], mine: string[], requestTotal: number) {
  const n: Record<string, number> = {
    hub: items.length + requestTotal,
    cross: items.filter(x => !x.p).length,
  };
  for (const p of mine) n[p] = items.filter(x => x.p === p).length;
  return n;
}

export const badgeText = (n: number) => (n > 99 ? '99+' : String(n));

const LEAD_GRACE = 24 * 3600 * 1000;
/** 加入申請、技能核准交給 leader；管理員只在沒有別的 leader 或超過 1 天時才算自己的 */
export function dueForMe(leaders: string[], meId: string, isAdmin: boolean, at: string, now: number) {
  if (leaders.includes(meId)) return true;
  return isAdmin && (!leaders.some(id => id !== meId) || now - Date.parse(at || '') > LEAD_GRACE);
}
