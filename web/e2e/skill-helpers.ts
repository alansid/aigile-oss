// 技能畫面測試共用：做 zip、建人和 AI、打開技能庫與上傳視窗
import { createHash, randomBytes } from 'node:crypto';
import { deflateRawSync } from 'node:zlib';
import { expect, type Page } from '@playwright/test';
import { sql } from './board-helpers';
import type { Server } from './server';
import { ok } from './settings-helpers';

export type ZipEntry = [name: string, body: string | Buffer, deflate?: boolean];

export function zip(name: string, entries: ZipEntry[]) {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let off = 0;
  for (const [path, body, deflate] of entries) {
    const raw = Buffer.from(body);
    const data = deflate ? deflateRawSync(raw) : raw;
    const nm = Buffer.from(path);
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0);
    h.writeUInt16LE(deflate ? 8 : 0, 8);
    h.writeUInt32LE(data.length, 18);
    h.writeUInt32LE(raw.length, 22);
    h.writeUInt16LE(nm.length, 26);
    parts.push(h, nm, data);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(deflate ? 8 : 0, 10);
    c.writeUInt32LE(data.length, 20);
    c.writeUInt32LE(raw.length, 24);
    c.writeUInt16LE(nm.length, 28);
    c.writeUInt32LE(off, 42);
    central.push(c, nm);
    off += 30 + nm.length + data.length;
  }
  const cd = Buffer.concat(central);
  const e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0);
  e.writeUInt16LE(entries.length, 8);
  e.writeUInt16LE(entries.length, 10);
  e.writeUInt32LE(cd.length, 12);
  e.writeUInt32LE(off, 16);
  return { name, mimeType: 'application/zip', buffer: Buffer.concat([...parts, cd, e]) };
}

export const skillFiles = (name: string) => [
  { path: 'SKILL.md', text: `---\nname: ${name}\ndescription: ${name} 的說明\n---\n規則\n` },
];

/** 第一位加入的是管理員 */
export const join = async (server: Server, name: string, role = 'PO') =>
  (await ok(server, null, '/api/join', 'POST', { name, role })) as {
    token: string;
    participant: { participantId: string };
  };

export async function makeAi(
  server: Server,
  token: string,
  name: string,
  roleKey = 'PG',
  projects = ['預設專案'],
): Promise<string> {
  const body = { projects, roleKey, role: roleKey, name, duties: 'x', style: 'x' };
  const ai = await ok(server, token, '/api/my-ais', 'POST', {
    ...body,
    autonomy: 'x',
    mustConfirm: 'x',
    handoff: 'x',
  });
  return ai.participantId;
}

export async function publish(
  server: Server,
  token: string,
  project: string,
  name: string,
  target: { roles?: string[]; aiIds?: string[] } = {},
): Promise<string> {
  const made = await ok(server, token, `/api/projects/${encodeURIComponent(project)}/skills`, 'POST', {
    files: skillFiles(name),
    ...target,
  });
  expect(made.skillId).toBeTruthy();
  return made.skillId;
}

/** 資料庫只存 Token 的雜湊：要以 AI 打 API 時換一組已知的 */
export function aiToken(server: Server, aiId: string) {
  const token = 'tt_' + randomBytes(24).toString('base64url');
  sql(
    server,
    'UPDATE participants SET token = ? WHERE id = ?',
    'h:' + createHash('sha256').update(token).digest('hex'),
    aiId,
  );
  return token;
}

/** 舊版與 React 的按鈕外框不同（手機寬度可能收起來），直接觸發點擊 */
export async function clickLibraryEntry(page: Page) {
  // React 手機寬度把這顆藏在上方列（getByRole 找不到隱藏元素），用文字找
  const entry = page.locator('#ma-skills').or(page.locator('button', { hasText: '技能庫 ›' }));
  await entry.first().dispatchEvent('click');
}

/** 技能庫裡的那張卡（舊版另有同 id 的黃條按鈕，用名稱分） */
export const skillCard = (page: Page, name: string) =>
  page.locator('.sk-card').filter({ has: page.locator('.sk-nm', { hasText: name }) });

/** 從「我的 AI」按「技能庫」：管理員和負責人進管理頁，其他人開視窗 */
export async function openLibrary(page: Page, server: Server) {
  await page.goto(`${server.url}/my-ai`);
  await clickLibraryEntry(page);
  await expect(page.locator('.sk-bar')).toBeVisible();
}

/** 「＋ 新增技能」→ 上傳自己的 */
export async function openUpload(page: Page) {
  await page.locator('.sk-bar [data-sknew]').click();
  await page.locator('[data-sknew-up]').click();
  await expect(page.locator('.modal.sk-up input[type="file"][accept*=".zip"]')).toBeAttached();
}

export async function pickZip(page: Page, file: ReturnType<typeof zip>) {
  await page.locator('.modal.sk-up input[type="file"][accept*=".zip"]').setInputFiles(file);
  await expect(page.locator('.sk-up-card')).toBeVisible();
}

/** 我的 AI › 某一隻 › 技能分頁的內容 */
export async function openAiSkills(page: Page, aiId: string) {
  const old = page.locator(`[data-act="row"][data-id="${aiId}"]`);
  const next = page.locator(`[data-testid="ai-row"][data-id="${aiId}"]`);
  await expect(old.or(next).first()).toBeVisible();
  const isOld = (await old.count()) > 0;
  const row = isOld ? old : next.locator('.ma-row');
  // 點名字那一段展開，避開列上的按鈕
  await row.locator('.ma-meta').click();
  const tabs = isOld
    ? page.locator(`[data-testid="ai-tab-skills"][data-id="${aiId}"]`)
    : next.getByTestId('ai-tab-skills');
  await tabs.click();
  return isOld ? page.locator(`[data-ma-skills="${aiId}"]`) : next;
}
