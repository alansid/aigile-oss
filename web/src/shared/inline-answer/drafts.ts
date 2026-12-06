// 行內回答草稿、手機展開項與移除通知名單的外部保存（背景資料刷新不會清掉輸入中的草稿）
import { useSyncExternalStore } from 'react';
import type { InlineAnswerKey } from './types';

const drafts = new Map<string, string>();
const removedMap = new Map<string, Set<string>>();
let openMobileKey: string | null = null;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach(fn => fn());
}

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};

export function getInlineDraft(key: InlineAnswerKey): string {
  return drafts.get(key) ?? '';
}

export function setInlineDraft(key: InlineAnswerKey, value: string) {
  if (drafts.get(key) === value) return;
  if (value) drafts.set(key, value);
  else drafts.delete(key);
  emit();
}

export function clearInlineDraft(key: InlineAnswerKey) {
  const changed = drafts.delete(key) || removedMap.delete(key) || openMobileKey === key;
  if (openMobileKey === key) openMobileKey = null;
  if (changed) emit();
}

export function useInlineDraft(key: InlineAnswerKey): [string, (value: string) => void] {
  const value = useSyncExternalStore(subscribe, () => getInlineDraft(key));
  return [value, next => setInlineDraft(key, next)];
}

const EMPTY_SET: ReadonlySet<string> = new Set();

export function getRemovedRecipients(key: InlineAnswerKey): ReadonlySet<string> {
  return removedMap.get(key) ?? EMPTY_SET;
}

export function removeInlineRecipient(key: InlineAnswerKey, participantId: string) {
  const prev = removedMap.get(key);
  if (prev?.has(participantId)) return;
  const next = new Set(prev);
  next.add(participantId);
  removedMap.set(key, next);
  emit();
}

export function useRemovedRecipients(key: InlineAnswerKey): ReadonlySet<string> {
  return useSyncExternalStore(subscribe, () => getRemovedRecipients(key));
}

export function getOpenMobileInline(): string | null {
  return openMobileKey;
}

export function setOpenMobileInline(key: string | null) {
  if (openMobileKey === key) return;
  openMobileKey = key;
  emit();
}

export function useOpenMobileInline(): [string | null, (key: string | null) => void] {
  const open = useSyncExternalStore(subscribe, getOpenMobileInline);
  return [open, setOpenMobileInline];
}
