// 設定類畫面測試共用：Token 登入、直接打 API 查伺服器狀態
import { expect, type Page } from '@playwright/test';
import type { Server } from './server';

export async function tokenLogin(page: Page, server: Server, token: string, path = '/') {
  await page.goto(`${server.url}/login`);
  await page.evaluate(t => localStorage.setItem('aigile-switch-token', t), token);
  await page.goto(`${server.url}${path}`);
}

export async function request(
  server: Server,
  token: string | null,
  path: string,
  method = 'GET',
  body?: unknown,
) {
  const res = await fetch(`${server.url}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: JSON.parse((await res.text()) || 'null') };
}

export async function ok(server: Server, token: string | null, path: string, method = 'GET', body?: unknown) {
  const res = await request(server, token, path, method, body);
  expect(res.status, `${method} ${path} ${JSON.stringify(res.body)}`).toBeLessThan(300);
  return res.body;
}

export const noHScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
