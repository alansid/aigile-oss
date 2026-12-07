// 啟動失敗的「複製診斷」：只放已遮罩的狀態、錯誤代號與時間，不放終端機原文
import { L } from '../../shared/i18n';
import { copyText } from '../../shared/ui/copy';

export interface Diagnostic {
  status?: string;
  error?: string;
  at?: string;
}
export async function copyDiagnostic(d: Diagnostic) {
  const body = { status: d.status || '', error: d.error || 'launch_failed', at: d.at || '' };
  return (await copyText(JSON.stringify(body, null, 2)))
    ? L('已複製診斷', 'Diagnostics copied')
    : L('複製失敗', 'Copy failed');
}
