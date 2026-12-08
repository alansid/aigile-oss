// 重發 Token 後「換上新 Token 並啟動」：真的伺服器，啟動器那一端照 API 扮演。
// 設了 SHOTS_DIR 時另存各狀態的畫面給 UX 對稿
import fs from 'node:fs';
import path from 'node:path';
import { expect, type Page } from '@playwright/test';
import { admin, openDb, passwordLogin, test, type Server } from './server';

const SHOTS = process.env.SHOTS_DIR || '';
const FOLDER = '/work/helper';
const AI = {
  projects: ['預設專案'],
  roleKey: 'PG',
  role: '程式開發',
  duties: 'x',
  style: 'x',
  autonomy: 'x',
  mustConfirm: 'x',
  handoff: 'x',
};

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
}

/** 假啟動器：配對好、用裝置金鑰呼叫啟動器 API */
async function pairDevice(server: Server, owner: string) {
  const { otp } = await server.post('/api/launcher/otp', {}, owner);
  const pair = { otp, name: 'MacBook-Pro', platform: 'darwin', workspace: FOLDER, folderControl: 1 };
  const device = await server.post('/api/launcher/pair', pair);
  const auth = { Authorization: `Bearer ${device.token}`, 'Content-Type': 'application/json' };
  const poll = async () => {
    const r = await fetch(server.url + '/api/launcher/poll', {
      headers: { ...auth, 'X-Aigile-Local-Consent': '1' },
    });
    return (await r.json()) as { jobs: { id: string }[] };
  };
  const send = (p: string, body: unknown) =>
    fetch(server.url + p, { method: 'POST', headers: auth, body: JSON.stringify(body) });
  await poll();
  const state = await (
    await fetch(server.url + '/api/launcher', { headers: { Authorization: `Bearer ${owner}` } })
  ).json();
  const generation: string = state.launchers[0].folderUsage[0].generation;
  /** 本人在電腦上按允許、視窗開好 */
  const open = async (jobId: string) => {
    const job = `/api/launcher/jobs/${jobId}`;
    expect((await send(job + '/approval/claim', {})).ok).toBe(true);
    expect((await send(job + '/approval/accept', { generation })).ok).toBe(true);
    expect((await send(job + '/ack', { status: 'opened' })).ok).toBe(true);
  };
  /** 視窗裡的啟動程式領接入設定，回裡面的 Token */
  const claim = async (jobId: string, currentToken?: string) => {
    const r = await send(`/api/launcher/jobs/${jobId}/setup`, { folder: FOLDER, currentToken });
    if (!r.ok) return { status: r.status, token: '' };
    const lines = (await r.text()).split(/\r?\n/);
    const at = lines.findIndex(l => l.includes('下一行整行就是 Token'));
    return {
      status: r.status,
      token: lines
        .slice(at + 1)
        .find(l => l.trim())!
        .trim(),
    };
  };
  return { id: device.launcherId as string, poll, send, open, claim };
}

const meStatus = async (server: Server, token: string) =>
  (await fetch(server.url + '/api/me', { headers: { Authorization: `Bearer ${token}` } })).status;

async function openMyAi(page: Page, server: Server) {
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto(server.url);
  await passwordLogin(page, admin.username, admin.password);
  await expect(page.getByTestId('app')).toBeVisible();
  await page.goto(server.url + '/my-ai');
}

/** 按下「換上新 Token 並啟動」，等伺服器建好工作：畫面先顯示送出中，這時啟動器可能還領不到 */
async function clickLaunch(page: Page) {
  const created = page.waitForResponse(r => r.url().endsWith('/launch') && r.request().method() === 'POST');
  await page.getByTestId('token-launch').click();
  return created;
}

async function reissue(page: Page, name: string) {
  const row = page.getByTestId('ai-row').filter({ hasText: name });
  await row.getByTestId('ai-more').click();
  await page.getByTestId('ai-menu-reissue').click();
  const response = page.waitForResponse(r => r.url().endsWith('/reissue'));
  await page.getByRole('button', { name: '重發', exact: true }).click();
  return (await (await response).json()).token as string;
}

test('有啟動器在線：按一下換上新 Token 並啟動；Token 只給那台電腦領一次、平台只存雜湊', async ({
  page,
  server,
}) => {
  const owner = await server.createAdmin();
  const ai = await server.post('/api/my-ais', { ...AI, name: '小幫手' }, owner);
  const device = await pairDevice(server, owner);
  const other = await server.post('/api/my-ais', { ...AI, name: '沒啟動器' }, owner);
  expect(other.participantId).toBeTruthy();

  // 先照平常啟動過一次：這台電腦登記了這隻 AI，本機有一組舊 Token
  const first = await server.post(
    `/api/my-ais/${ai.participantId}/launch`,
    { launcherId: device.id, folder: FOLDER, tool: 'claude' },
    owner,
  );
  await device.open(first.job.id);
  const old = (await device.claim(first.job.id)).token;
  expect(await meStatus(server, old)).toBe(200);
  expect((await device.send(`/api/launcher/jobs/${first.job.id}/closed`, {})).ok).toBe(true);

  await openMyAi(page, server);
  const shown = await reissue(page, '小幫手');
  const auto = page.getByTestId('token-auto');
  await expect(auto).toHaveAttribute('data-way', 'ready');
  await shot(page, 'c1-ready');

  const created = clickLaunch(page);
  await expect(auto).toHaveAttribute('data-way', 'sending');
  await expect(page.getByTestId('token-short')).toBeDisabled();
  await page.keyboard.press('Escape'); // 送出中關不掉
  await expect(auto).toBeVisible();
  await shot(page, 'c4-sending');
  await created;

  const [job] = (await device.poll()).jobs;
  await device.open(job.id);
  const fresh = await device.claim(job.id, old);
  expect(fresh.status).toBe(200);
  expect([old, shown]).not.toContain(fresh.token);
  expect((await device.claim(job.id, old)).status).toBe(410); // 只能領一次
  expect(await meStatus(server, old)).toBe(401);
  expect(await meStatus(server, shown)).toBe(401);
  await expect(page.getByTestId('token-launched')).toBeVisible({ timeout: 10000 });
  await shot(page, 'c5-done-waiting');
  // 平台 20 秒才記一次「最後出現」，前面舊 Token 剛記過：歸零，下面這次連上才看得出來
  const clock = await openDb(server);
  await clock.prepare('UPDATE participants SET last_seen_at = 0 WHERE id = ?').run(ai.participantId);
  await clock.close();
  expect(await meStatus(server, fresh.token)).toBe(200); // AI 用新 Token 連上
  await expect(page.getByTestId('token-steps').locator('[data-step="done"]')).toHaveCount(4, {
    timeout: 10000,
  });
  await expect(page.getByTestId('token-manual')).toHaveCount(0);

  const db = await openDb(server);
  const rows = JSON.stringify([
    await db.prepare('SELECT * FROM participants').all(),
    await db.prepare('SELECT * FROM app_settings').all(),
    await db.prepare('SELECT * FROM launcher_jobs').all(),
  ]);
  await db.close();
  for (const secret of [old, shown, fresh.token]) expect(rows).not.toContain(secret);

  await page.getByTestId('token-done').click();
  await expect(auto).toHaveCount(0);
});

test('沒啟動器照舊給接入文字；舊版、離線、舊視窗開著、被拒絕各有說法', async ({ page, server }) => {
  const owner = await server.createAdmin();
  await server.post('/api/my-ais', { ...AI, name: '沒啟動器' }, owner);
  await openMyAi(page, server);
  await reissue(page, '沒啟動器');
  const auto = page.getByTestId('token-auto');
  await expect(auto).toHaveAttribute('data-way', 'none');
  await expect(page.getByTestId('token-short')).toBeVisible();
  await expect(page.getByTestId('token-launch')).toHaveCount(0);
  await shot(page, 'c3-no-launcher');
  await page.getByTestId('token-setup').click();
  await expect(page.locator('.ma-launch-dialog')).toContainText(/--otp-stdin/);
  await page.keyboard.press('Escape');

  const ai = await server.post('/api/my-ais', { ...AI, name: '小幫手' }, owner);
  const device = await pairDevice(server, owner);
  const first = await server.post(
    `/api/my-ais/${ai.participantId}/launch`,
    { launcherId: device.id, folder: FOLDER, tool: 'claude' },
    owner,
  );
  await device.open(first.job.id);
  await device.claim(first.job.id);

  // 剛才開的視窗還在
  await page.reload();
  await reissue(page, '小幫手');
  await expect(auto).toHaveAttribute('data-way', 'running');
  await expect(page.getByTestId('token-launch')).toBeDisabled();
  await shot(page, 'c1b-old-window');
  await device.send(`/api/launcher/jobs/${first.job.id}/closed`, {});
  await expect(auto).toHaveAttribute('data-way', 'ready', { timeout: 10000 });

  // 本人在電腦上拒絕
  const created = clickLaunch(page);
  await expect(auto).toHaveAttribute('data-way', 'sending');
  await created;
  const [job] = (await device.poll()).jobs;
  await device.send(`/api/launcher/jobs/${job.id}/ack`, { status: 'refused', detail: 'consent_denied' });
  await expect(page.getByTestId('token-failed')).toContainText('拒絕', { timeout: 10000 });
  await expect(page.getByTestId('token-short')).toBeVisible();
  await expect(page.getByTestId('token-copy')).toBeVisible();
  await shot(page, 'c6-failed');
  await page.getByRole('button', { name: '關閉' }).first().click();

  // 啟動器太舊、離線：改寫啟動器狀態
  for (const [way, change] of [
    ['old', { capabilities: [] }],
    ['offline', { online: false }],
  ] as const) {
    await page.route('**/api/launcher', async route => {
      const json = await (await route.fetch()).json();
      json.launchers = json.launchers.map((c: object) => ({ ...c, ...change }));
      if (way === 'offline')
        for (const v of Object.values<{ launcherOnline: boolean }>(json.ais)) v.launcherOnline = false;
      await route.fulfill({ json });
    });
    await reissue(page, '小幫手');
    await expect(auto).toHaveAttribute('data-way', way);
    await expect(page.getByTestId('token-launch')).toBeDisabled();
    await expect(auto).toContainText('aigile-cli@');
    await shot(page, way === 'old' ? 'c2-old-launcher' : 'c3b-offline');
    await page.getByRole('button', { name: '關閉' }).first().click();
    await page.unroute('**/api/launcher');
  }
});
