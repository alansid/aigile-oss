// C-xxx [需確認] 的選項解析（網頁 public/app.js 有同一份，questions-test 會比對兩邊結果一致）
// 規則：看過「選項：」或「問題N：」之後，緊接 2～6 行 A.～F.／①～⑥ 就是選項。
//   - 「問題N：」下面直接列 A.～F.（漏寫「選項：」）也算
//   - 「選項：」寫在「問題N：」前面也算
//   - 「選項：」同一行連寫、加項目符號或粗體的，先由 normalizeOptions 整理
//   - 只有「問題N：」提示、但這題後面另有「選項：」時，以「選項：」底下那組為準（前面的 ①② 當說明文字）
// 回傳 [{ no, title, opts: [{ key, label }], named }]
export const OPT_LETTER = /^\s*(?:[（(]([A-F])[）)]|([A-F])\s*[.、:：）)])\s*(\S.*)$/;
export const OPT_CIRCLE = /^\s*([①②③④⑤⑥])\s*(\S.*)$/;
export const OPT_HEAD = /^\s*選項\s*[:：]\s*$/;
export const Q_HEAD = /^\s*問題\s*(\d+)\s*[:：]\s*(.*)$/;
// AI 常把選項加項目符號、粗體、「A（建議）：」，或整排寫在同一行。先整理成「選項：」＋一行一個 A.，再照原規則解析
// 只整理「選項：」後面緊接的那一組（中間只能隔空行或「問題N：」），內文其他列點不動；本來就認得的寫法原樣保留
const OPT_CUE = /^\s*(?:(?:[-*•・]|#{1,6})\s+)?(?:\*\*)?選項(?:\*\*)?\s*[:：](?:\*\*)?\s*(.*)$/;
const OPT_CUE_MID = /^(.*[。；;，,！!？?、）)\]】\s])選項\s*[:：]\s*(.*)$/; // 寫在句子後面：「要上線嗎？選項：A. 上 B. 不上」
const strictOpt = l => OPT_LETTER.test(l) || OPT_CIRCLE.test(l);
const plainOpt = l => l.replace(/\*\*/g, '').replace(/^\s*(?:[-*•・]\s*|\d+[.)]\s+)/, '').trim();
function looseOpt(line) { // 認得就回標準寫法，不認得回 null
  const s = plainOpt(line), a = /^(?:[（(]([A-F])[）)]|([A-F])(?:\s*[（(]([^（）()\n]{1,12})[）)])?\s*[.、:：）)])\s*(\S.*)$/.exec(s);
  if (a) return `${a[1] || a[2]}. ${a[4].trim()}${a[3] ? `（${a[3].trim()}）` : ''}`;
  return OPT_CIRCLE.test(s) ? s : null;
}
const anyOpt = l => strictOpt(l) || looseOpt(l) !== null;
function inlineOpts(line) { // 「A. 通過 B. 退回」：要從 A 開始照順序、至少兩個
  const s = plainOpt(line), re = /(^|[\s／/；;，,、。|｜])(?:[（(]([A-F])[）)]|([A-F])(?:\s*[（(]([^（）()\n]{1,12})[）)])?\s*[.、:：）)])\s*/g, at = [];
  for (let m; (m = re.exec(s));) {
    if ((m[2] || m[3]) !== 'ABCDEF'[at.length] || (!at.length && m.index)) continue;
    at.push({ key: m[2] || m[3], note: m[4], from: m.index, to: re.lastIndex });
  }
  if (at.length < 2) return null;
  const out = at.map((x, k) => ({ ...x, label: s.slice(x.to, at[k + 1]?.from).replace(/[\s／/；;，,、|｜]+$/, '').replace(/\s+或$/, '') }));
  return out.every(x => x.label) ? out.map(x => `${x.key}. ${x.label}${x.note ? `（${x.note.trim()}）` : ''}`) : null;
}
function cueAt(lines, i) { // 這行是「選項：」：回 { pre, rest }（前面的句子、同一行的選項），不是回 null
  const l = lines[i], c = OPT_CUE.exec(l);
  if (c) { const rest = c[1].replace(/\*\*$/, '').trim(); return !rest ? {} : anyOpt(rest) ? { rest } : null; }
  const m = strictOpt(l) ? null : OPT_CUE_MID.exec(l);
  if (!m) return null;
  const pre = m[1].replace(/[\s，,；;、]+$/, ''), rest = m[2].trim();
  if (rest) return anyOpt(rest) ? { pre, rest } : null;
  const next = lines.slice(i + 1).find(x => x.trim());
  return next && anyOpt(next) ? { pre } : null;
}
export function normalizeOptions(text) {
  const lines = String(text).split('\n');
  let adj = false; // 剛看過「選項：」，還沒遇到別的內容
  for (let i = 0; i < lines.length; i++) {
    const cue = cueAt(lines, i);
    if (cue) {
      if (!OPT_HEAD.test(lines[i])) lines.splice(i, 1, ...(cue.pre ? [cue.pre] : []), '選項：', ...(cue.rest ? [cue.rest] : []));
      if (cue.pre) i++;
      adj = true; continue;
    }
    if (!adj || !lines[i].trim() || Q_HEAD.test(lines[i])) continue;
    adj = false;
    const run = [];
    while (i + run.length < lines.length && anyOpt(lines[i + run.length])) run.push(lines[i + run.length]);
    const fixed = run.length === 1 ? inlineOpts(run[0]) || run : run.length <= 6 ? run.map(l => strictOpt(l) ? l : looseOpt(l)) : run;
    lines.splice(i, run.length, ...fixed);
    i += Math.max(fixed.length, 1) - 1;
  }
  return lines.join('\n');
}
export function parseQuestions(text) {
  const lines = normalizeOptions(text).split('\n'), out = [];
  let lastQ = null, lastEnd = -1, cue = null; // cue：上一組選項之後看過的提示（'opt'＝選項：、'q'＝問題N：）
  for (let i = 0; i < lines.length; i++) {
    const qh = Q_HEAD.exec(lines[i]);
    if (qh) { lastQ = { no: Number(qh[1]), title: qh[2].trim(), at: i }; if (cue !== 'opt') cue = 'q'; continue; }
    if (OPT_HEAD.test(lines[i])) { cue = 'opt'; continue; }
    if (!cue) continue;
    const opts = [];
    let j = i;
    for (; j < lines.length && opts.length < 7; j++) {
      const a = OPT_LETTER.exec(lines[j]), c = OPT_CIRCLE.exec(lines[j]);
      if (a) opts.push({ key: a[1] || a[2], label: a[3].trim() });
      else if (c) opts.push({ key: c[1], label: c[2].trim() });
      else break;
    }
    if (!opts.length) continue;
    if (cue === 'q') { // 只有「問題N：」提示：這題後面（下一個「問題N：」之前）還有「選項：」就跳過這組
      let k = j, later = false;
      for (; k < lines.length && !Q_HEAD.test(lines[k]); k++) if (OPT_HEAD.test(lines[k])) { later = true; break; }
      if (later) { i = j - 1; continue; }
    }
    const keys = opts.map(o => o.key);
    if (opts.length >= 2 && opts.length <= 6 && new Set(keys).size === keys.length) {
      const q = lastQ && lastQ.at > lastEnd ? lastQ : null;
      out.push({ no: q ? q.no : out.length + 1, title: q ? q.title : '', opts, named: !!q });
      lastEnd = j - 1;
      cue = null;
    }
    i = j - 1;
  }
  return out;
}
// [需確認] 有「選項：」或 A./B. 條列卻沒變成按鈕（或有題目沒解析到選項）：發文時擋下（post-format.js），判斷模糊的只提醒
export const NO_BUTTONS = '沒有變成按鈕';
const hasCue = lines => lines.some(l => OPT_CUE.test(l) || OPT_CUE_MID.test(l));
export function optionWarnings(text) {
  if (!/^\s*(?:\[[^\]\n]{0,12}\]\s*)*\[需確認\]/.test(String(text))) return [];
  const lines = normalizeOptions(text).split('\n');
  const optLike = lines.filter(l => OPT_LETTER.test(l)).length;
  const qs = parseQuestions(text), heads = new Set(lines.map(l => Q_HEAD.exec(l)?.[1]).filter(Boolean));
  const missing = [...heads].filter(n => !qs.some(q => q.named && String(q.no) === n));
  const HOW = '「選項：」單獨一行，下一行起一個選項一行，緊接 2～6 行 A.～F.（中間不空行、不加粗、不加項目符號）';
  if (!qs.length && (optLike >= 2 || hasCue(lines))) return [`這則 [需確認] 有「選項：」或 A./B. 條列，但${NO_BUTTONS}：${HOW}。`];
  const broken = missing.filter(n => { // 這題寫了「選項：」卻解析不到：一定是寫錯，不是開放題
    const st = lines.findIndex(l => Q_HEAD.exec(l)?.[1] === n), en = lines.findIndex((l, k) => k > st && Q_HEAD.test(l));
    return hasCue(lines.slice(st + 1, en < 0 ? undefined : en));
  });
  if (broken.length) return [`這則 [需確認] 的問題${broken.join('、')}有「選項：」，但${NO_BUTTONS}：${HOW}。`];
  if (missing.length && optLike >= 2) return [`這則 [需確認] 的問題${missing.join('、')}沒有解析到選項，不會出按鈕。這題本來就要人自由回答的話不用改；要出按鈕，下次在該題下一行寫「選項：」，再緊接 2～6 行 A.～F.（規格 3.9.1）。`];
  return [];
}
