import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { findBrowser, startKit, until } from './browser-kit.js';

if (!findBrowser()) {
  console.log('Skip button consistency: Chrome or Edge required');
  process.exit(0);
}

const shots = process.env.BTN_CONSIST_SHOTS;
if (shots) fs.mkdirSync(shots, { recursive: true });
const kit = await startKit('p524');
try {
  const created = (await kit.call(null, '/api/join', 'POST', { name: '王小明', role: 'PO' })).body;
  const { token } = created;
  assert.ok(token, JSON.stringify(created.error || created));
  const createdProject = (await kit.call(token, '/api/projects', 'POST', { name: 'Demo' })).body;
  const project = (await kit.call(token, '/api/projects')).body.items.find(p => p.id === createdProject.id);
  const base = '/p/' + encodeURIComponent(project.slug) + '/settings/repositories';
  const root = '/api/projects/' + encodeURIComponent(project.id) + '/repo';
  const repos = [
    { name: 'Platform', url: 'https://github.com/example/platform', branch: 'main', primary: true },
    { name: 'Open source', url: 'https://github.com/example/open-source', branch: 'main', primary: false },
  ];
  const saved = await kit.call(token, root, 'PUT', { items: repos });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));

  const ai = await kit.call(token, '/api/my-ais', 'POST', {
    name: 'ButtonTestAI', projects: [project.id], role: 'PG', roleKey: 'PG',
    duties: 'Fixture', style: 'Fixture', autonomy: 'Fixture', mustConfirm: 'Fixture', handoff: 'Fixture',
  });
  assert.equal(ai.status, 201, JSON.stringify(ai.body.error));

  const { cdp, js, login } = await kit.browser(1280, 860);
  const query = (selector, code) => js('((el) => {' + code + '})(document.querySelector(' + JSON.stringify(selector) + '))');
  const click = selector => query(selector, 'el.click(); return true;');
  const visible = selector => query(selector, 'return !!el?.getClientRects().length;');
  const screenshot = async name => {
    if (!shots) return;
    const { result } = await cdp('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(shots, name + '.png'), Buffer.from(result.data, 'base64'));
  };

  for (const [lang, width] of [['zh', 1280], ['zh', 375], ['en', 1280], ['en', 375]]) {
    await cdp('Emulation.setDeviceMetricsOverride', { width, height: 860, deviceScaleFactor: 1, mobile: width < 600 });
    await login(token, base);
    await js('localStorage.setItem("aigile-lang",' + JSON.stringify(lang) + '); true');
    await login(token, base);
    await until(() => visible('#repo-form .repo-row'), 8000, 'repository editor');
    assert.equal(await js('document.documentElement.scrollWidth <= document.documentElement.clientWidth'), true);
    const layout = await js(`(() => {
      const row = document.querySelector('.repo-row');
      const test = row.querySelector('[data-repo-test]');
      const remove = row.querySelector('[data-remove]');
      const add = document.querySelector('.repo-add');
      return {
        equal: test.offsetHeight === remove.offsetHeight,
        height: test.offsetHeight,
        iconWidth: remove.offsetWidth,
        named: !!remove.title && !!remove.getAttribute('aria-label'),
        dashed: getComputedStyle(add).borderTopStyle,
        full: add.offsetWidth === document.querySelector('#repo-form').clientWidth,
      };
    })()`);
    assert.deepEqual(layout, {
      equal: true, height: width < 600 ? 44 : 32,
      iconWidth: width < 600 ? 44 : 32, named: true,
      dashed: 'dashed', full: true,
    });

    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 });
    const removeButton = '.repo-row [data-remove]';
    const color = selector => query(selector, 'return getComputedStyle(el).color;');
    assert.equal(await color(removeButton), await color('.repo-test-result'), 'remove is gray at rest');
    if (width === 1280) {
      const point = await query(removeButton, 'const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 };');
      await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point });
      assert.notEqual(await color(removeButton), await color('.repo-test-result'), 'remove changes color on hover');
      await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 });
    }

    await js(`(() => {
      const fetchOriginal = window.fetch;
      window.fetch = async (resource, options) => {
        if (!String(resource).endsWith('/repo/test')) return fetchOriginal(resource, options);
        const { url } = JSON.parse(options.body);
        await new Promise(resolve => { window.finishRepoTest = resolve; });
        return url.endsWith('/platform')
          ? Response.json({ repository: 'example/platform', branch: 'main', sha: 'a'.repeat(40) })
          : Response.json({ error: { message: 'Repository not found' } }, { status: 404 });
      };
      return true;
    })()`);
    const isEnglish = lang === 'en' && await js('document.documentElement.lang.startsWith("en")');
    const status = row => `[data-row="${row}"] [data-repo-result]`;
    const test = row => `[data-row="${row}"] [data-repo-test]`;
    await click(test(0));
    assert.equal(await query(test(0), 'return el.disabled;'), true);
    assert.match(await query(status(0), 'return el.textContent;'), isEnglish ? /Testing/ : /測試中/);
    assert.equal(await query(status(1), 'return el.textContent;'), '');
    await js('window.finishRepoTest(); true');
    await until(() => query(status(0), 'return el.classList.contains("connected");'));
    assert.match(await query(status(0), 'return el.textContent;'), isEnglish ? /Connected/ : /連得到/);
    assert.match(await query(status(0), 'return el.textContent;'), / · a{7}$/);
    await click(test(1));
    await js('window.finishRepoTest(); true');
    await until(() => query(status(1), 'return el.classList.contains("error");'));
    assert.match(await query(status(1), 'return el.textContent;'), /Repository not found/);

    await query('[data-row="0"] .repo-grip', 'el.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })); return true;');
    assert.match(await query(status(1), 'return el.textContent;'), /example\/platform/);
    assert.equal(await visible('[data-settings-save]'), true, 'keyboard reorder exposes save');
    await screenshot(lang + '-' + width + '-repositories');
    for (let i = 0; i < 3; i++) await click('.repo-add');
    assert.equal(await query('.repo-add', 'return el.disabled;'), true);
    assert.equal(await query('[data-settings-save]', 'return el.classList.contains("primary");'), true);
    await click('[data-row="4"] [data-remove]');
    assert.equal(await query('.repo-add', 'return el.disabled;'), false);
    assert.deepEqual((await kit.call(token, '/api/projects')).body.items.find(p => p.id === project.id).repositories.map(p => p.name), repos.map(p => p.name));

    await login(token, '/my-ai');
    await until(() => visible('.ma-more'), 8000, 'My AI menu');
    assert.equal(await query('[data-act=local-launch]', 'return el.classList.contains("primary");'), false);
    await click('.ma-more');
    await click('.ma-menu [data-act="edit"]');
    await until(() => visible('#ai-form'), 8000, 'edit AI form');
    const footer = await js(`(() => {
      const modal = document.querySelector('#ai-form').closest('.modal');
      return [...modal.querySelectorAll('.modal-foot .btn')].filter(b => b.getClientRects().length)
        .map(b => ({ primary: b.classList.contains('primary'), height: b.offsetHeight }));
    })()`);
    assert.deepEqual(footer.map(b => b.primary), [false, true]);
    assert.ok(footer.every(b => b.height >= (width < 600 ? 44 : 36)));
    assert.equal(await js('document.documentElement.scrollWidth <= document.documentElement.clientWidth'), true);
    await js("Promise.all(document.querySelector('#ai-form').closest('.modal').getAnimations({ subtree: true }).map(animation => animation.finished))");
    await screenshot(lang + '-' + width + '-edit-ai');
  }
  console.log('button-consistency-ui-test: repository buttons, row feedback, and Edit AI passed');
} finally {
  await kit.stop();
}
