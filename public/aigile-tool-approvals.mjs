// Codex 與 Antigravity 喚醒腳本共用的 Aigile MCP 工具核准清單。
// 平台每新增一個工具都要放進其中一張表，scripts/agent-tools-test.js 會比對平台的工具清單。

// 不用人按就能執行
export const AUTO_APPROVED_TOOLS = [
  'aigile_ack', 'aigile_batch', 'aigile_card_create', 'aigile_card_get',
  'aigile_card_handover', 'aigile_card_update', 'aigile_cards', 'aigile_dm',
  'aigile_doc_read', 'aigile_doc_upload', 'aigile_history', 'aigile_inbox', 'aigile_kb_read', 'aigile_kb_search', 'aigile_kb_write', 'aigile_me', // 知識庫工具（kb_write 只寫知識頁，跟發文、改卡同級）
  'aigile_memory', 'aigile_post', 'aigile_read', 'aigile_team', 'aigile_theme_design', 'aigile_use',
  'aigile_review', 'aigile_review_request', 'aigile_change_upload',
  'aigile_flow_reply', 'aigile_step_report', 'aigile_step_ask', 'aigile_step_done', 'aigile_step_assign', 'aigile_step_decide',
];

// 每次都要人核准
export const HUMAN_APPROVAL_TOOLS = [
  'aigile_review_diff', // 上傳呼叫端給的任意差異內容
];
