// 舊式 commit／push 請示的顯示分類和版本辨識。執行授權仍由伺服器核對。
const SHA40_RE = /\b([0-9a-f]{40})\b/gi;
const PUSH_NEG_RE =
  /(?:不要|先不|暫不|還不|不需|不用|無需|不會|勿|未|不|don't|do\s+not|not\s+to|without)\s*(?:直接|一起|順便)?(?:push(?:es|ed|ing)?|推送)/gi;
const PUSH_ASK_RE = /(?:^|[^a-z])push(?:es|ed|ing)?(?=$|[^a-z])|推送/i;
const PUSH_TARGET_RE =
  /(?:要\s*push\s*的\s*SHA|push\s*(?:的\s*)?SHA|推送\s*(?:的\s*)?SHA|SHA\s*to\s*push)\s*[:：]?\s*\b([0-9a-f]{40})\b/gi;
const PUSH_AFTER_RE = /(?:push(?:es|ed|ing)?|推送)[^\n]{0,20}\b([0-9a-f]{40})\b/gi;
const BASE_SHA_RE = /(?:基底|基準|parent|base)\s*(?:版本|SHA|HEAD|commit)?\s*[:：]?\s*\b[0-9a-f]{40}\b/gi;
const COMMIT_DONE_RE = /(?:已(?:經)?|先前|上次|前次|剛剛?)\s*commit\b|\bcommit(?:ted)?\s*(?:完成|已做好)/gi;
const COMMIT_EXPLICIT_RE =
  /(?:請|要|能否|可以|是否|同意|授權)[^\n]{0,12}\bcommit\b|\bcommit\b[^\n]{0,8}[?？]/i;

export function parseGitAuth(text) {
  const pushAsk = PUSH_ASK_RE.test(text.replace(PUSH_NEG_RE, ' '));
  const commitAsk = /\bcommit\b/i.test(text.replace(COMMIT_DONE_RE, ' ')) || COMMIT_EXPLICIT_RE.test(text);
  const labeled = [...text.matchAll(PUSH_TARGET_RE)].map(x => x[1]).filter(Boolean);
  let shas = [];
  if (pushAsk) {
    if (labeled.length) {
      shas = [...new Set(labeled)];
    } else if (!commitAsk) {
      const cleaned = text.replace(BASE_SHA_RE, ' ');
      const direct = [...cleaned.matchAll(PUSH_AFTER_RE)].map(x => x[1]).filter(Boolean);
      const fallback = cleaned.match(SHA40_RE) ?? [];
      shas = [...new Set(direct.length ? direct : fallback)];
    }
  }
  return { commitAsk, pushAsk, shas };
}
