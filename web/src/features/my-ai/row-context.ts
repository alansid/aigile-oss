import { L } from '../../shared/i18n';
import { when } from './when';
import type { Tools } from './use-tools';
import type { MyAiItem, RowContext } from './types';

function copiedAt(id: string, now: number) {
  try {
    const at = JSON.parse(localStorage.getItem('aigile-ma-copied') || '{}')[id];
    return at && now - at < 15 * 60_000 ? at : 0;
  } catch {
    return 0; // 瀏覽器擋 storage
  }
}
export const rowContext = (ai: MyAiItem, tools: Tools, now: number): RowContext => ({
  now,
  L,
  when,
  tool: tools.of(ai),
  closedTool: tools.closed(ai),
  copiedAt: copiedAt(ai.participantId, now),
});
