import { useProjects } from '../../../shared/api/queries';
import { useCardsCache } from '../../../shared/cards';
import { cardRefsIn } from '../../../shared/todo';

/** 文字裡提到的卡號（舊版 cardRefsIn） */
export function useCardRefs() {
  const cards = useCardsCache().data;
  const projects = useProjects().data?.items;
  const byId = new Map(Object.entries(cards?.byId ?? {}));
  const codes = (projects ?? []).map(p => p.code).filter((c): c is string => !!c);
  return { byId, loaded: !!cards?.loaded, refsIn: (text: string) => cardRefsIn(text, byId, codes) };
}
