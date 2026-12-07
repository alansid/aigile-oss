// 「程式變更」視窗：把一個檔的 unified diff 行轉成表格列（單欄／左右對照），跟舊版 displayPatch 同一套規則
export type LineKind = 'context' | 'del' | 'add';
export interface Cell {
  number: number;
  text: string;
}
export type PatchRow =
  | { kind: 'hunk'; text: string }
  | { kind: 'unified'; type: LineKind; oldNo?: number; newNo?: number; sign: string; text: string }
  | { kind: 'split'; left: (Cell & { type: LineKind }) | null; right: (Cell & { type: LineKind }) | null };

const HUNK = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

export function patchRows(lines: string[], split: boolean): PatchRow[] {
  const rows: PatchRow[] = [];
  let oldLine = 0;
  let newLine = 0;
  let inHunk = false;
  let deleted: Cell[] = [];
  let added: Cell[] = [];
  const flush = () => {
    const n = Math.max(deleted.length, added.length);
    for (let i = 0; i < n; i++) {
      const left = deleted[i];
      const right = added[i];
      rows.push({
        kind: 'split',
        left: left ? { ...left, type: 'del' } : null,
        right: right ? { ...right, type: 'add' } : null,
      });
    }
    deleted = [];
    added = [];
  };
  for (const line of lines) {
    const hunk = HUNK.exec(line);
    if (hunk) {
      flush();
      oldLine = Number(hunk[1]);
      newLine = Number(hunk[2]);
      inHunk = true;
      rows.push({ kind: 'hunk', text: line });
      continue;
    }
    if (!inHunk || ![' ', '+', '-'].includes(line[0] ?? '')) continue;
    const old = line[0] === '+' ? null : { number: oldLine++, text: line.slice(1) };
    const next = line[0] === '-' ? null : { number: newLine++, text: line.slice(1) };
    if (!split) {
      rows.push({
        kind: 'unified',
        type: old && next ? 'context' : old ? 'del' : 'add',
        oldNo: old?.number,
        newNo: next?.number,
        sign: line[0]!,
        text: line.slice(1),
      });
    } else if (old && next) {
      flush();
      rows.push({
        kind: 'split',
        left: { ...old, type: 'context' },
        right: { ...next, type: 'context' },
      });
    } else if (old) deleted.push(old);
    else if (next) added.push(next);
  }
  flush();
  return rows;
}

export interface Counted {
  added?: number;
  removed?: number;
  status?: string;
}
/** 「＋N −M」：全是新增檔又沒有刪行時不寫 −0 */
export function counts(files: Counted[]) {
  const added = files.reduce((n, f) => n + (f.added ?? 0), 0);
  const removed = files.reduce((n, f) => n + (f.removed ?? 0), 0);
  return { added, removed, showRemoved: removed > 0 || !files.every(f => f.status === 'A') };
}
/** 五格比例條：幾格綠 */
export const meterGreen = (f: Counted) =>
  Math.round((5 * (f.added ?? 0)) / ((f.added ?? 0) + (f.removed ?? 0) || 1));
/** 鎖檔預設收起 */
export const defaultOpen = (name: string) => !/lock(?:\.json)?$/.test(name);
