// 一行啟動：裡面帶一次性連結。對話接續的選項沿用舊版預設（不帶）
import { api } from '../../shared/api/api';
import { t } from '../../shared/i18n';
import { copyText } from '../../shared/ui/copy';
import { currentStartShell } from './start-shell';

export const hasStartLine = (tool: string) => ['claude', 'codex', 'antigravity', 'copilot'].includes(tool);

export async function copyStartLine(id: string, tool: string) {
  const r = await api<{ startLine?: string }>(`/api/my-ais/${encodeURIComponent(id)}/onboarding-link`, {
    method: 'POST',
    body: { autoStandby: true, start: true, tool, shell: currentStartShell() },
  });
  if (!r.startLine) return t('這個工具沒有一行啟動，請用「複製接入文字」');
  return (await copyText(r.startLine))
    ? t('已複製。貼到這隻 AI 工作資料夾的終端機，按 Enter（15 分鐘內）')
    : t('複製失敗，請手動複製');
}
