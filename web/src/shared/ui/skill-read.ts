// 上傳前在瀏覽器讀資料夾／zip、先看一遍（舊版 skReadZip、skReadFolder、skStrip、skPreview；伺服器會再檢查一次）
import { isScript } from './skill-files.ts';

export interface ReadFile {
  path: string;
  text?: string;
  /** 不是文字檔時的位元組數 */
  binary?: number;
}
export type TextFile = { path: string; text: string };

const SCRIPT_EXT = /\.(sh|bash|zsh|ps1|psm1|bat|cmd|py|js|mjs|cjs|ts|rb|pl|php|lua|go|exe|dll|so)$/i;
const TEST_PATH = /(^|\/)(tests?|__tests__|fixtures?|corpus|testdata|snapshots?)\/|\.(test|spec)\.[a-z]+$/i;
/** 會執行的＝腳本副檔名且不在測試資料夾 */
export const runs = (path: string) => SCRIPT_EXT.test(path) && !TEST_PATH.test(path);
export const NAME_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const skillNameOf = (text: string) => /^---\r?\n[\s\S]*?^name:\s*([^\s#]+)/m.exec(text)?.[1] ?? '';

/** 腳本的一行用途：開頭第一行註解（跳過 #!、空行） */
export function purposeOf(text: string): string {
  for (const line of text.split('\n').slice(0, 20)) {
    const s = line.trim();
    if (!s || s.startsWith('#!') || /^['"]use strict/.test(s)) continue;
    const m = /^(?:\/\/+|#+|\/\*+|\*+|--|"""|''')\s*(.*?)\s*(?:\*\/)?$/.exec(s);
    if (m?.[1] && !/^[-=*#/ ]+$/.test(m[1])) return m[1].slice(0, 80);
    if (!m) return '';
  }
  return '';
}

function decode(buf: Uint8Array, path: string): ReadFile {
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
    return text.includes('\u0000') ? { path, binary: buf.length } : { path, text };
  } catch {
    return { path, binary: buf.length };
  }
}
// .git、.DS_Store、Mac 壓縮的附檔（技能包的 .claude-plugin 要留）
const skip = (path: string) =>
  path.split('/').some(s => (s.startsWith('.') && s !== '.claude-plugin') || s === '__MACOSX');

export type ZipError = { kind: 'notZip' | 'broken' } | { kind: 'method'; name: string };
export class SkillZipError extends Error {
  detail: ZipError;
  constructor(detail: ZipError) {
    super(detail.kind);
    this.detail = detail;
  }
}

/** 只要 stored／deflate，用瀏覽器內建解壓 */
export async function readZip(file: Blob): Promise<ReadFile[]> {
  const buf = new Uint8Array(await file.arrayBuffer());
  const dv = new DataView(buf.buffer);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--)
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  if (eocd < 0) throw new SkillZipError({ kind: 'notZip' });
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out: ReadFile[] = [];
  for (let k = 0; k < count; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new SkillZipError({ kind: 'broken' });
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extra = dv.getUint16(p + 30, true);
    const comment = dv.getUint16(p + 32, true);
    const off = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(buf.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extra + comment;
    if (name.endsWith('/') || skip(name)) continue;
    const start = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true);
    const raw = buf.slice(start, start + csize);
    let data: Uint8Array;
    if (method === 0) data = raw;
    else if (method === 8) {
      const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      data = new Uint8Array(await new Response(stream).arrayBuffer());
    } else throw new SkillZipError({ kind: 'method', name });
    out.push(decode(data, name));
  }
  return out;
}

export async function readFolder(list: Iterable<File>): Promise<ReadFile[]> {
  const out: ReadFile[] = [];
  for (const f of list) {
    const path = f.webkitRelativePath || f.name;
    if (!skip(path)) out.push(decode(new Uint8Array(await f.arrayBuffer()), path));
  }
  return out;
}

/** 外面常多一層（my-skill/SKILL.md）：全部同一個最上層資料夾就拿掉 */
export function stripTop(files: ReadFile[]): ReadFile[] {
  const tops = new Set(files.map(f => f.path.split('/')[0]));
  const wrapped =
    tops.size === 1 &&
    files.every(f => f.path.includes('/')) &&
    !files.some(f => f.path === 'SKILL.md' || f.path.startsWith('.claude-plugin/'));
  return wrapped ? files.map(f => ({ ...f, path: f.path.split('/').slice(1).join('/') })) : files;
}

const KEYISH =
  /-----BEGIN [A-Z ]*PRIVATE KEY-----|\bAKIA[0-9A-Z]{16}\b|\bsk-[A-Za-z0-9_-]{20,}|\bghp_[A-Za-z0-9]{30,}/;

function parseManifest(text: string): { name?: unknown; description?: unknown } | null {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export function previewSkill(all: ReadFile[]) {
  const files = all.filter((f): f is TextFile => typeof f.text === 'string');
  const binary = all.filter(f => typeof f.text !== 'string').map(f => f.path);
  const size = files.reduce((sum, f) => sum + new TextEncoder().encode(f.text).length, 0);
  const scripts = files.filter(f => isScript(f.path));
  const keys = files.filter(f => KEYISH.test(f.text)).map(f => f.path);
  const base = { files, size, scripts, keys };
  const manifest = files.find(f => f.path === '.claude-plugin/plugin.json');
  if (manifest) {
    const meta = parseManifest(manifest.text);
    const skills = files.filter(f => /^skills\/[^/]+\/SKILL\.md$/.test(f.path)).length;
    const executed = scripts.filter(f => runs(f.path));
    return {
      ...base,
      pack: true as const,
      name: typeof meta?.name === 'string' ? meta.name : '',
      description: String(meta?.description ?? ''),
      metaOk: !!meta,
      hasSkill: skills > 0,
      skills,
      agents: files.filter(f => /^agents\/[^/]+\.md$/.test(f.path)).length,
      runs: executed.map(f => ({ path: f.path, purpose: purposeOf(f.text) })),
      testData: scripts.length - executed.length,
      skipped: binary,
      binary: [] as string[],
    };
  }
  const main = files.find(f => f.path === 'SKILL.md');
  const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(main?.text ?? '')?.[1] ?? '';
  const value = (key: string) =>
    (new RegExp(`^${key}:\\s*(.*)$`, 'm').exec(front)?.[1] ?? '').replace(/^["']|["']$/g, '').trim();
  return {
    ...base,
    pack: false as const,
    name: value('name'),
    description: value('description'),
    hasSkill: !!main,
    binary,
  };
}
export type Preview = ReturnType<typeof previewSkill>;

export const limitOf = (v: Preview) =>
  v.pack ? { bytes: 5 * 1048576, files: 800 } : { bytes: 1048576, files: 100 };

export function previewBad(v: Preview): boolean {
  const limit = limitOf(v);
  return (
    !v.hasSkill ||
    !v.name ||
    !NAME_RE.test(v.name) ||
    (!v.pack && !v.description) ||
    v.size > limit.bytes ||
    v.files.length > limit.files ||
    v.keys.length > 0 ||
    v.binary.length > 0
  );
}
