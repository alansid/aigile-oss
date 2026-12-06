// 「要你處理」件數：側欄、專案下拉、分頁標題共用。放在 LiveProvider 裡面
import { useEffect, type ReactNode } from 'react';
import type { Me } from '../../shared/api/types';
import { badgeText, useTodo } from '../../shared/todo';
import { groupName } from '../../shared/ui/group-name';

export function TodoBadges({ me, children }: Props) {
  const { counts } = useTodo(me);
  const total = counts.hub ?? 0;
  useEffect(() => {
    document.title = (total ? `(${badgeText(total)}) ` : '') + groupName;
  }, [total]);
  return <>{children(counts)}</>;
}
interface Props {
  me: Me;
  children: (counts: Record<string, number>) => ReactNode;
}
