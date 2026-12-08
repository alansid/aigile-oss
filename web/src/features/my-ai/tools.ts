export const AI_TOOLS = [
  ['claude', 'Claude Code'],
  ['codex', 'Codex'],
  ['antigravity', 'Antigravity CLI'],
  ['copilot', 'Copilot CLI'],
  ['other', '其他'],
] as const;
export const toolName = (v: string | undefined) => AI_TOOLS.find(x => x[0] === v)?.[1] ?? '';
/** 跟 packages/aigile-launcher 同版 */
export const LAUNCHER_CLI = 'npx --yes aigile-cli@1.4.7';
