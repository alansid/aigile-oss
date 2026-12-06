// 成員頁會寫入伺服器的動作（照舊版 permSetRo、permQuickAdd、permSave）
import { api } from '../../../../shared/api/api';
import { L } from '../../../../shared/i18n';

const MATRIX = '/api/members/matrix';
const put = <T>(body: unknown) => api<T>(MATRIX, { method: 'PUT', body });

interface Impact {
  name: string;
  added: string[];
  removed: string[];
  returnedCards: string[];
}
export interface DryRun {
  crossChanges?: Array<{ name: string; crossRole: boolean }>;
  leaderChanges?: Array<{ name: string; leader: boolean; project: string; auto?: boolean }>;
  roleChanges?: Array<{ name: string; project: string; role?: string }>;
  roChanges?: Array<{ returnedCards: string[] }>;
  impact?: Impact[];
}

export const dryRun = (changes: unknown[]) => put<DryRun>({ changes, dryRun: true });
export const saveChanges = (changes: unknown[]) => put<unknown>({ changes });

/** 把某人在某專案設成唯讀（或改回）後的 readOnlyIn */
export function readOnlyChange(
  readOnly: Record<string, string[]> | undefined,
  projectIds: string[],
  id: string,
  project: string,
  on: boolean,
) {
  const current = projectIds.filter(x => readOnly?.[x]?.includes(id));
  const next = on ? [...new Set([...current, project])] : current.filter(x => x !== project);
  return [{ id, readOnlyIn: next }];
}

/** 確認框的逐條影響 */
export function impactLines(dry: DryRun, projName: (id: string) => string) {
  const sep = L('、', ', ');
  const lines: string[] = [];
  for (const c of dry.crossChanges ?? [])
    lines.push(
      c.crossRole
        ? L(
            `${c.name}：設為跨專案角色（自動在所有專案）`,
            `${c.name}: becomes a cross-project role (in every project)`,
          )
        : L(`${c.name}：取消跨專案角色`, `${c.name}: no longer a cross-project role`),
    );
  for (const c of dry.leaderChanges ?? []) {
    const auto = c.auto ? L('（已移出專案）', ' (removed from the project)') : '';
    lines.push(
      (c.leader
        ? L(
            `${c.name}：成為${projName(c.project)}的專案負責人`,
            `${c.name}: becomes project lead of ${projName(c.project)}`,
          )
        : L(
            `${c.name}：不再是${projName(c.project)}的專案負責人`,
            `${c.name}: no longer project lead of ${projName(c.project)}`,
          )) + auto,
    );
  }
  for (const c of dry.roleChanges ?? []) {
    const role = c.role || L('未設定', 'Unset');
    lines.push(
      L(
        `${c.name}：在${projName(c.project)}的角色改成${role}`,
        `${c.name}: role in ${projName(c.project)} becomes ${role}`,
      ),
    );
  }
  for (const x of dry.impact ?? []) {
    const added = x.added.map(projName).join(sep);
    const removed = x.removed.map(projName).join(sep);
    const parts = [
      x.added.length ? L(`加入 ${added}`, `joins ${added}`) : '',
      x.removed.length ? L(`離開 ${removed}`, `leaves ${removed}`) : '',
    ].filter(Boolean);
    const cards = x.returnedCards.join(sep);
    const back = x.returnedCards.length
      ? L(
          `（${x.returnedCards.length} 張卡退回待處理：${cards}）`,
          ` (${x.returnedCards.length} cards return to the queue: ${cards})`,
        )
      : '';
    lines.push(`${x.name}${L('：', ': ')}${parts.join(L('；', '; '))}${back}`);
  }
  return lines;
}
