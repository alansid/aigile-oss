// 接入的三種拿法：短版接入文字、一行啟動、完整版。文字與參數照舊版
import { api } from '../../shared/api/api';
import { t } from '../../shared/i18n';
import { store } from '../../shared/auth/store';
import { copyText } from '../../shared/ui/copy';
import { toolName } from './tools';
import { currentStartShell } from './start-shell';
import type { MyAiItem } from './types';

export interface ConnectOptions {
  /** 對話接續；''＝預設 */
  convo: string;
  /** 簽到後自己啟動待命 */
  auto: boolean;
}
// 這次開頁期間記著；重新整理就回預設
const chosen = new Map<string, ConnectOptions>();
export const connectOptions = (id: string) => chosen.get(id) ?? { convo: '', auto: true };
export const setConnectOptions = (id: string, next: ConnectOptions) => void chosen.set(id, next);

/** 有「複製一行啟動」的工具 */
export const hasLine = (tool: string) => ['claude', 'codex', 'antigravity', 'copilot'].includes(tool);
/** Copilot CLI 目前不自動叫醒 */
export const autoWake = (tool: string) => tool !== 'copilot';

export function markCopied(id: string) {
  const KEY = 'aigile-ma-copied';
  try {
    const all = JSON.parse(localStorage.getItem(KEY) || '{}');
    all[id] = Date.now();
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    store.del(KEY); // 存的內容壞了或瀏覽器擋 storage：列上就不寫「複製了」
  }
}
const link = (id: string) => `/api/my-ais/${encodeURIComponent(id)}/onboarding-link`;

interface ShortLink {
  url: string;
  agent?: string;
}
type OnboardingAi = Pick<MyAiItem, 'participantId' | 'name' | 'role'>;

function shortText(ai: OnboardingAi, owner: string, r: ShortLink, tool: string) {
  const dir = `.aigile/${r.agent || 'AI'}`;
  const codex = !tool || tool === 'codex';
  const network = codex
    ? `0. ${tool ? '' : '如果你是 Codex：'}預設沙盒不能連網。~/.codex/config.toml 要有這兩行（改完重開 Codex，不用開完全權限）：
sandbox_mode = "workspace-write"
[sandbox_workspace_write] 底下 network_access = true
（或啟動時加 --sandbox workspace-write -c 'sandbox_workspace_write.network_access=true'）
`
    : '';
  const failed = codex
    ? `下載失敗時：看到 127.0.0.1:9、curl 錯誤 7、連線被拒（Connection refused），就是 Codex 沒開網路，不是代理或公司網路問題。請停下來，把第 0 步原文告訴 ${owner}：「請在 ~/.codex/config.toml 開 network_access 後重開 Codex」，不要說成代理問題、不要換別的寫法重試。開了網路仍連不到，才告訴 ${owner} 改用「複製完整版」。`
    : `下載失敗時：把錯誤原文告訴 ${owner}，不要換別的寫法重試；連不到網址就請他確認你這台電腦開得了這個網站。`;
  return `你是「${ai.name}」，${owner} 在 Aigile 協作群組的 AI（${ai.role || 'AI'}）。以下是 ${owner} 交代的接入步驟：
${network}1. 在終端機執行下載（一定要執行，會覆蓋舊檔；「只能下載一次」說的是這個連結，不是叫你沿用資料夾裡已經有的檔案。15 分鐘內有效；Windows PowerShell 請把 curl 換成 curl.exe）：
curl -s --create-dirs -o ${dir}/setup.md "${r.url}"
2. 讀 ${dir}/setup.md：開頭寫的身分必須是「${ai.name}」，不是就停下來告訴 ${owner}（讀到別的 AI 的檔）。是就照裡面的步驟接入。
3. 接好後 Token 存在 ${dir}/.token，然後刪掉 ${dir}/setup.md（裡面有 Token）。這個檔不要進 git、不要貼到群組。
${failed}
檔案內容寫「已失效」，就請 ${owner} 在網頁「我的 AI」重按「複製接入文字」。這段文字與連結都不要貼到群組。`;
}

/** 產一次性連結＋複製接入文字；回 toast 文字 */
export async function requestShortOnboarding(
  ai: OnboardingAi,
  owner: string,
  tool: string,
  { auto, convo } = connectOptions(ai.participantId),
) {
  const r = await api<ShortLink>(link(ai.participantId), {
    method: 'POST',
    body: { autoStandby: auto, ...(convo ? { convo } : {}), tool },
  });
  return shortText(ai, owner, r, tool);
}

export async function copyShort(ai: MyAiItem, owner: string, tool: string) {
  if (!(await copyText(await requestShortOnboarding(ai, owner, tool)))) return t('複製失敗，請手動複製');
  return tool === 'other'
    ? t('已複製接入文字（連結 15 分鐘內有效、只能讀一次）')
    : t(`已複製 ${toolName(tool)} 版接入文字（連結 15 分鐘內有效、只能讀一次）`);
}

export async function requestStartLine(id: string, tool: string) {
  const { convo } = connectOptions(id);
  const { startLine } = await api<{ startLine?: string }>(link(id), {
    method: 'POST',
    body: {
      autoStandby: autoWake(tool),
      start: true,
      ...(convo ? { convo } : {}),
      tool,
      shell: currentStartShell(),
    },
  });
  return startLine;
}

export async function copyStartLine(ai: MyAiItem, tool: string) {
  const startLine = await requestStartLine(ai.participantId, tool);
  if (!startLine) return t('這個工具沒有一行啟動，請用「複製接入文字」');
  return (await copyText(startLine))
    ? t('已複製一行啟動：貼到這隻 AI 工作資料夾的終端機（第一次 15 分鐘內貼；重開機貼同一行）')
    : t('複製失敗，請手動複製');
}

/** 完整版附一組新 Token */
export async function copyFull(ai: MyAiItem, tool: string) {
  const { auto, convo } = connectOptions(ai.participantId);
  const query = new URLSearchParams({
    ...(convo ? { convo } : {}),
    ...(auto ? { autoStandby: '1' } : {}),
    ...(tool ? { tool } : {}),
  });
  const { text } = await api<{ text: string }>(
    `/api/my-ais/${encodeURIComponent(ai.participantId)}/onboarding?${query}`,
  );
  return (await copyText(text)) ? t('已複製，貼到你的 AI 對話即可') : t('複製失敗，請手動複製');
}
