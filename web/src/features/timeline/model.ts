export const hour = 60 * 60 * 1000;
export const day = 24 * hour;
export type Scale = 'hour' | 'day' | 'week';

export interface Card {
  id: string;
  parentId: string | null;
  title: string;
  createdAt: string;
  doneAt: string | null;
  submittedAt: string | null;
  status: string;
  owner: string | null;
  developer: string | null;
  changes: { at: string; from: string; to: string }[];
}

export interface Span {
  start: number;
  end: number;
  status: string;
}

export interface Row {
  card: Card;
  depth: number;
  owner: string | null;
  spans: Span[];
  waiting: Span | null;
  childCount: number;
  doneCount: number;
  collapsed: boolean;
  finished: boolean;
}

export const closed = (card: Card) => card.status === '已完成' || card.status === '已封存';
const time = (value: string | null) => (value ? Date.parse(value) : NaN);
const finish = (card: Card, now: number) =>
  closed(card) ? (Number.isFinite(time(card.doneAt)) ? time(card.doneAt) : time(card.createdAt)) : now;

export function cardSpans(card: Card, end: number, finished: boolean): Span[] {
  const start = time(card.createdAt);
  if (finished) return [{ start, end, status: '已完成' }];
  const changes = card.changes
    .map(change => ({ ...change, at: time(change.at) }))
    .filter(change => change.at >= start && change.at < end)
    .sort((a, b) => a.at - b.at);
  const result: Span[] = [{ start, end, status: changes[0]?.from ?? card.status }];
  for (const change of changes) {
    const previous = result.at(-1)!;
    if (previous.status === change.to) continue;
    const prior = result.at(-2);
    if (prior?.status === change.to && change.at - previous.start < 10 * 60 * 1000) {
      prior.end = end;
      result.pop();
    } else {
      previous.end = change.at;
      result.push({ start: change.at, end, status: change.to });
    }
  }
  return result;
}

export function timeline(
  cards: Card[],
  now: number,
  from: number,
  to: number,
  parentId: string,
  parentsOnly: boolean,
  folded: Record<string, boolean>,
) {
  const byId = new Map(cards.map(card => [card.id, card]));
  const children = new Map<string, Card[]>();
  for (const card of cards) {
    if (!card.parentId || !byId.has(card.parentId)) continue;
    const group = children.get(card.parentId) ?? [];
    group.push(card);
    children.set(card.parentId, group);
  }
  const parents = cards.filter(card => children.has(card.id)).reverse();
  const hasSubmission = (card: Card) => !!card.parentId && Number.isFinite(time(card.submittedAt));
  const endOf = (card: Card): number =>
    hasSubmission(card) && !closed(card) ? finish(byId.get(card.parentId!) ?? card, now) : finish(card, now);
  const result: Row[] = [];
  const visited = new Set<string>();
  function add(card: Card, depth: number) {
    if (visited.has(card.id)) return;
    visited.add(card.id);
    const group = children.get(card.id) ?? [];
    const start = time(card.createdAt);
    const submitted = hasSubmission(card) ? time(card.submittedAt) : NaN;
    const parent = card.parentId ? byId.get(card.parentId) : undefined;
    const waitingUntil = parent && Number.isFinite(submitted) ? finish(parent, now) : NaN;
    const finished = closed(card) || Number.isFinite(submitted);
    const ownEnd = Number.isFinite(submitted) ? submitted : finish(card, now);
    const solidEnd = group.reduce((end, child) => Math.max(end, endOf(child)), ownEnd);
    const visible = start < to && Math.max(solidEnd, waitingUntil || 0) >= from;
    const collapsed = parentsOnly || (folded[card.id] ?? (closed(card) && parentId !== card.id));
    if (visible && (!parentsOnly || group.length)) {
      result.push({
        card,
        depth,
        owner: (finished && card.developer) || card.owner,
        spans: group.length
          ? [{ start, end: solidEnd, status: closed(card) ? '已完成' : card.status }]
          : cardSpans(card, Math.max(start, solidEnd), finished),
        waiting: waitingUntil > submitted ? { start: submitted, end: waitingUntil, status: 'waiting' } : null,
        childCount: group.length,
        doneCount: group.filter(child => closed(child) || hasSubmission(child)).length,
        collapsed,
        finished,
      });
    }
    if (!collapsed) for (const child of group) add(child, depth + 1);
  }
  const selected = byId.get(parentId);
  if (selected) add(selected, 0);
  else for (const card of cards) if (!card.parentId || !byId.has(card.parentId)) add(card, 0);
  const releases = parents.filter(
    card => closed(card) && time(card.doneAt) >= from && time(card.doneAt) < to,
  );
  return { rows: result, parents, releases };
}

export function localDay(value: number, offset = 0) {
  const date = new Date(value);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset).getTime();
}

export function rangeTicks(from: number, to: number, scale: Scale) {
  const result: number[] = [];
  let at = scale === 'hour' ? from : localDay(from);
  while (at < to) {
    if (at >= from) result.push(at);
    at = scale === 'hour' ? at + hour : localDay(at, scale === 'day' ? 1 : 7);
  }
  return result;
}
