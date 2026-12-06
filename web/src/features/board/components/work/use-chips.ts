import { L, t } from '../../../../shared/i18n';
import { statusName, useWork } from '../../work/context';
import { activeChips } from '../../work/filter-text';
import { NONE_OWNER } from '../../work/logic';

export const typeLabel = (type: string) => (type === '決策' ? L('決策', 'Decision') : L('工作', 'Task'));

export function useOwnerName() {
  const { people } = useWork();
  return (id: string) =>
    id === NONE_OWNER
      ? L('沒有負責人', 'No assignee')
      : (people.find(p => p.participantId === id)?.name ?? id);
}

export function useChips() {
  const { state } = useWork();
  const owner = useOwnerName();
  return activeChips(state, { owner, status: statusName, type: typeLabel }, { t, L });
}
