// web/src 裡所有 t() 的中文都要有英文（缺字讓測試失敗）。變數位置代入 1 再查
import fs from 'node:fs';
import path from 'node:path';
import { expect } from '@playwright/test';
import ts from 'typescript';
import { test } from './server';

const SRC = path.join(import.meta.dirname, '..', 'src');

function keys(file: string) {
  const out: string[] = [];
  const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const text = (n: ts.Node): void => {
    if (ts.isStringLiteralLike(n)) out.push(n.text);
    else if (ts.isTemplateExpression(n))
      out.push(n.head.text + n.templateSpans.map(s => '1' + s.literal.text).join(''));
    else if (ts.isConditionalExpression(n)) {
      text(n.whenTrue);
      text(n.whenFalse);
    }
  };
  const walk = (n: ts.Node) => {
    if (ts.isCallExpression(n) && n.expression.getText(source) === 't' && n.arguments[0])
      text(n.arguments[0]);
    ts.forEachChild(n, walk);
  };
  walk(source);
  return out;
}

test('字典不缺字', async ({ page, server }) => {
  const all = fs
    .readdirSync(SRC, { recursive: true, encoding: 'utf8' })
    .filter(f => /\.tsx?$/.test(f) && !f.endsWith('.test.ts'))
    .flatMap(f => keys(path.join(SRC, f)))
    .filter(k => /[一-鿿]/.test(k));
  await page.addInitScript(() => localStorage.setItem('aigile-lang', 'en'));
  await page.goto(server.url);
  await expect(page.getByTestId('join')).toBeVisible();
  const missing = await page.evaluate(
    list => list.filter(k => /[一-鿿]/.test((window as never as I18n).aigileI18n.t(k).replace(/1/g, ''))),
    [...new Set(all)],
  );
  expect(missing).toEqual([]);
});
type I18n = { aigileI18n: { t: (key: string) => string } };
