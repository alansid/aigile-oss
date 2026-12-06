import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect } from '@playwright/test';
import { call } from './board-helpers';
import { admin, test as base } from './server';

const secret = 'fixture-turnstile-secret';
const token = 'fixture-verified';

const test = base.extend({
  // Playwright requires destructured fixture dependencies, even when this fixture has none.
  // eslint-disable-next-line no-empty-pattern
  env: async ({}, use) => {
    const verifier = createServer((req, res) => {
      let body = '';
      req.on('data', chunk => {
        body += String(chunk);
      });
      req.on('end', () => {
        const values = new URLSearchParams(body);
        res.setHeader('Content-Type', 'application/json');
        res.end(
          JSON.stringify({ success: values.get('secret') === secret && values.get('response') === token }),
        );
      });
    });
    await new Promise<void>(resolve => verifier.listen(0, '127.0.0.1', resolve));
    try {
      await use({
        TURNSTILE_SITE_KEY: 'fixture-site-key',
        TURNSTILE_SECRET: secret,
        TURNSTILE_VERIFY_URL: `http://127.0.0.1:${(verifier.address() as AddressInfo).port}/siteverify`,
      });
    } finally {
      await new Promise<void>(resolve => verifier.close(() => resolve()));
    }
  },
});

test('registration and password login require the local verification challenge at the right time', async ({
  page,
  server,
}) => {
  const owner = await server.post('/api/join', {
    ...admin,
    passwordAgain: admin.password,
    turnstileToken: token,
  });
  let loads = 0;
  await page.route('https://challenges.cloudflare.com/**', async route => {
    loads++;
    await route.fulfill({
      contentType: 'application/javascript',
      body: `window.turnstile={render(el,o){
        const button=document.createElement('button');
        button.type='button';
        button.className='fixture-challenge';
        button.textContent='Verify fixture';
        button.onclick=()=>o.callback('${token}');
        el.append(button);
        el.dataset.fixtureSize=o.size;
        return 'fixture';
      },reset(){}};`,
    });
  });

  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(server.url);
  await expect(page.locator('#self-join')).toBeVisible();
  await expect(page.locator('#login-ts')).toBeHidden();
  expect(loads).toBe(0);
  await page.locator('#self-join').click();
  const join = page.locator('#join-form');
  await expect(join.locator('#join-desc')).toContainText(/申請加入專案|join a project/i);
  const verifyJoin = join.locator('.fixture-challenge');
  await expect(verifyJoin).toBeVisible();
  await expect(join.locator('[data-fixture-size]')).toHaveAttribute('data-fixture-size', 'flexible');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  for (const [name, value] of Object.entries({
    name: 'FixtureMember',
    role: 'QA',
    username: 'fixture.member',
    password: 'member-password-123',
    passwordAgain: 'member-password-123',
  }))
    await join.locator(`[name=${name}]`).fill(value);
  await join.locator('#join-submit').click();
  await expect(join.locator('#join-error')).not.toBeEmpty();
  await verifyJoin.click();
  const joined = page.waitForResponse(
    response =>
      new URL(response.url()).pathname === '/api/join' &&
      response.request().method() === 'POST' &&
      response.ok(),
  );
  await join.locator('#join-submit').click();
  const member = await (await joined).json();
  expect((await call<{ name: string }>(server, member.token, '/api/me')).name).toBe('FixtureMember');
  await expect(page.getByTestId('app')).toBeVisible();
  expect(loads).toBe(1);

  await page.evaluate(() => localStorage.removeItem('aigile-switch-token'));
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto(server.url + '/login');
  await page.locator('#self-join').click();
  await page.locator('#join-back').click();

  const user = page.getByTestId('login-username');
  const password = page.getByTestId('login-password');
  const submit = page.getByTestId('login-password-submit');
  await user.fill(admin.username);
  for (let i = 1; i <= 3; i++) {
    const failure = page.waitForResponse(
      response => new URL(response.url()).pathname === '/api/auth/password' && !response.ok(),
    );
    await password.fill('incorrect-' + i);
    await submit.click();
    await failure;
    if (i < 3) await expect(page.locator('#login-ts')).toBeHidden();
  }
  const verifyLogin = page.locator('#login-ts .fixture-challenge');
  await expect(verifyLogin).toBeVisible();
  await password.fill(admin.password);
  const rejected = page.waitForResponse(
    response => new URL(response.url()).pathname === '/api/auth/password' && !response.ok(),
  );
  await submit.click();
  expect((await rejected).status()).toBeGreaterThanOrEqual(400);
  await verifyLogin.click();
  const signedIn = page.waitForResponse(
    response => new URL(response.url()).pathname === '/api/auth/password' && response.ok(),
  );
  await submit.click();
  const session = await (await signedIn).json();
  const own = await call<{ participantId: string }>(server, owner.token, '/api/me');
  expect((await call<{ participantId: string }>(server, session.token, '/api/me')).participantId).toBe(
    own.participantId,
  );
  await expect(page.getByTestId('app')).toBeVisible();
});
