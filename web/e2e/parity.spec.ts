// 把登入相關畫面的文字與截圖存下來，舊版、React 版各跑一次後比對
import fs from 'node:fs';
import { expect } from '@playwright/test';
import { react, test } from './server';

const OUT = process.env.SHOTS;

test.describe('舊版與 React 版比對', () => {
  test.skip(!OUT, '只在要出比對截圖時跑');
  test.use({ viewport: { width: 1280, height: 800 } });
  for (const lang of ['zh', 'en'])
    test(`登入頁 ${lang}`, async ({ page, server }) => {
      await server.createAdmin();
      await page.addInitScript(l => localStorage.setItem('aigile-lang', l), lang);
      await page.goto(server.url);
      await expect(page.getByTestId('login-password')).toBeVisible();
      const name = `${OUT}/login-${lang}-${react ? 'react' : 'old'}`;
      await page.screenshot({ path: name + '.png' });
      fs.writeFileSync(name + '.txt', (await page.getByTestId('join').innerText()).replace(/\n+/g, '\n'));
    });
});
