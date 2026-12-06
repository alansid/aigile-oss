import type { Me } from '../../shared/api/types';
import { L } from '../../shared/i18n';
import { useTodo } from '../../shared/todo';

/** 團隊頁摘要列：這個專案有幾件要你處理（舊版 renderTeamPage） */
export function TeamTodoLink({ me, project, onOpen }: { me: Me; project: string; onOpen: () => void }) {
  const count = useTodo(me).counts[project];
  if (!count) return <small>{L('沒有要你處理的事', 'Nothing needs you')}</small>;
  return (
    <button type="button" className="link" onClick={onOpen}>
      {L('要你處理', 'Needs you')} {count} ›
    </button>
  );
}
