import { expect, type Locator } from '@playwright/test';
import { call, openApp, requestId } from './board-helpers';
import { test } from './server';

async function contrast(label: Locator) {
  return label.evaluate(element => {
    const rgb = (color: string) => (color.match(/[\d.]+/g) ?? []).map(Number);
    const luminance = (color: number[]) => {
      const [r, g, b] = color.slice(0, 3).map(channel => {
        const value = channel / 255;
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    let background = [255, 255, 255];
    for (let parent: Element | null = element; parent; parent = parent.parentElement) {
      const color = rgb(getComputedStyle(parent).backgroundColor);
      if (color.length === 3 || color[3] === 1) {
        background = color;
        break;
      }
    }
    const text = luminance(rgb(getComputedStyle(element).color));
    const surface = luminance(background);
    return (Math.max(text, surface) + 0.05) / (Math.min(text, surface) + 0.05);
  });
}

test('waiting and blocked labels remain legible in the work overview and board', async ({ page, server }) => {
  const owner = await server.createAdmin();
  const {
    participantId,
    projects: [project],
  } = await call(server, owner, '/api/me');
  const { token, participant } = await server.post('/api/join', { name: '陳大文', role: 'PG' });
  await call(server, token, '/api/projects/' + encodeURIComponent(project) + '/join-requests', 'POST', {
    note: '',
  });
  const {
    items: [request],
  } = await call(server, owner, '/api/join-requests');
  await call(server, owner, '/api/join-requests/' + request.id + '/approve', 'POST', {
    role: '',
    readOnly: false,
  });
  await call(server, owner, '/api/cards', 'POST', {
    requestId: requestId(),
    project,
    title: '首頁改版',
    status: '受阻',
    blocker: '設計稿還沒來',
    waitForId: participant.participantId,
  });
  await call(server, owner, '/api/cards', 'POST', {
    requestId: requestId(),
    project,
    type: '決策',
    title: '要不要上線',
    question: '這週要不要上線？',
    options: ['上線', '先不要'],
    recommendation: '上線',
    deciderId: participantId,
  });

  await page.emulateMedia({ colorScheme: 'light' });
  await openApp(page, server, '/p/main/work');
  const show = (view: 'A' | 'B') => page.locator(`[data-view="${view}"]:visible`).click();
  await show('A');
  const waiting = page.locator('.crow-wait.me').first();
  const blocked = page.locator('.crow-wait.bad').first();
  await expect(waiting).toHaveCSS('color', 'rgb(154, 52, 18)');
  await expect(blocked).toHaveCSS('color', 'rgb(153, 27, 27)');

  for (const scheme of ['system', 'manual']) {
    await test.step(scheme, async () => {
      await page.emulateMedia({ colorScheme: scheme === 'system' ? 'dark' : 'light' });
      if (scheme === 'manual') {
        await page.evaluate(() => {
          document.documentElement.dataset.theme = 'dark';
        });
      }
      await show('A');
      for (const label of [waiting, blocked]) {
        await expect.poll(() => contrast(label)).toBeGreaterThanOrEqual(4.5);
      }
      await show('B');
      for (const label of [page.locator('.cwait.me').first(), page.locator('.cwait.bad').first()]) {
        await expect.poll(() => contrast(label)).toBeGreaterThanOrEqual(4.5);
      }
    });
  }
});
