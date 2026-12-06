import { L } from '../../../../shared/i18n';
import { statusName } from '../../work/context';
import type { BoardColumn } from '../../work/logic';

export function columnLabel(column: BoardColumn) {
  if (column.id != null && column.name === '待整理') return L('待整理', 'Triage');
  if (column.id == null || column.name === column.category) return statusName(column.category);
  return column.name;
}
