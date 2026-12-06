// 技能檔案的判斷與逐行比較（跟舊版、伺服器 src/skills.js 同一套）
const SCRIPT_EXT = /\.(sh|bash|zsh|ps1|psm1|bat|cmd|py|js|mjs|cjs|ts|rb|pl|php|lua|go|exe|dll|so)$/i;
export const isScript = (path: string) =>
  path.split('/').slice(0, -1).includes('scripts') || SCRIPT_EXT.test(path);

export type DiffLine = [' ' | '+' | '-', string];
/** 太大的檔回 null，直接顯示全文 */
export function diffLines(a: string, b: string): DiffLine[] | null {
  const x = a.split('\n');
  const y = b.split('\n');
  if (x.length * y.length > 4e6) return null;
  const table = Array.from({ length: x.length + 1 }, () => new Uint32Array(y.length + 1));
  for (let i = x.length - 1; i >= 0; i--)
    for (let j = y.length - 1; j >= 0; j--)
      table[i]![j] =
        x[i] === y[j] ? table[i + 1]![j + 1]! + 1 : Math.max(table[i + 1]![j]!, table[i]![j + 1]!);
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < x.length && j < y.length) {
    if (x[i] === y[j]) {
      out.push([' ', x[i]!]);
      i++;
      j++;
    } else if (table[i + 1]![j]! >= table[i]![j + 1]!) out.push(['-', x[i++]!]);
    else out.push(['+', y[j++]!]);
  }
  while (i < x.length) out.push(['-', x[i++]!]);
  while (j < y.length) out.push(['+', y[j++]!]);
  return out;
}
