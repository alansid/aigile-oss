// 接入分頁的固定說明文字
export const CONVO_OPTIONS = [
  ['', '太長才換新（建議）'],
  ['auto', '太長才換新'],
  ['fresh', '每次叫醒開新對話'],
  ['keep', '一直接續同一個對話'],
] as const;
export const CONVO_LABELS: Record<string, string> = {
  '': '預設：太長才換新（建議）',
  auto: '太長才換新',
  fresh: '每次叫醒開新對話',
  keep: '一直接續同一個對話',
};
export const CONVO_HINT: Record<string, string> = {
  '': '太長＝同一個對話叫醒滿 10 次（喚醒腳本會數），滿了自動開新對話：省用量，平常也看得到過程。',
  auto: '太長＝同一個對話叫醒滿 10 次（喚醒腳本會數），滿了自動開新對話：省用量，平常也看得到過程。',
  fresh: '最省用量。注意：Claude Code 選這個會在背景另開對話，你在畫面上看不到它在做什麼。',
  keep: '對話越長，每次叫醒越貴；只在需要一路看紀錄時用。',
};

export const TIPS: Record<string, string[]> = {
  codex: [
    '一行啟動：貼到這隻 AI 工作資料夾的終端機，會下載核對腳本、裝通用 MCP 與技能、在背景開 watcher，最後開 Codex 帶入接入提示（Codex 視窗開著才會處理工作；關掉的話，工作會等你下次打開再做）。貼了就算同意自動待命；第一次要在 15 分鐘內貼，重開機貼同一行就接回。',
  ],
  claude: [
    '一行啟動：貼到這隻 AI 工作資料夾的終端機，會下載核對腳本、裝通用 MCP 與技能、在背景開 watcher，最後開 Claude Code 並帶入待命提示。貼了就算同意自動待命；第一次要在 15 分鐘內貼，重開機貼同一行就接回。打 /clear 可以省用量（不打也能用，進度都存在平台上）。',
  ],
  antigravity: [
    '一行啟動：貼到這隻 AI 工作資料夾的終端機，會下載核對腳本、裝技能與規則、把通用 MCP 加進 Antigravity CLI 設定（不寫 Token、不動你原有的其他 MCP）、在背景開 watcher，最後開 Antigravity CLI 帶入接入提示。預設沙盒下 MCP 可直連平台，不用開完全權限；開著視窗才會處理，關掉就等下次打開。貼了就算同意自動待命；第一次要在 15 分鐘內貼，重開機貼同一行就接回。',
  ],
  copilot: [
    '一行啟動：貼到這隻 AI 工作資料夾的終端機，會下載核對腳本、裝技能、把通用 MCP 加進 Copilot CLI 的 MCP 設定（不寫 Token、不動你原有的其他 MCP），最後開 Copilot CLI 帶入接入提示。第一次用 Copilot CLI 要先執行 copilot 登入 GitHub；第一次要在 15 分鐘內貼。',
    '目前要人開視窗叫它做事，自動叫醒之後支援（不會在背景開 watcher）。每叫它做一次事扣 1 次 premium 請求，免費版每月只有 50 次。',
  ],
};
