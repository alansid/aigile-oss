import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startKit, until, findBrowser } from './browser-kit.js';

if (!findBrowser()) { console.log('repository editor test skipped: browser unavailable'); process.exit(0); }
const kit = await startKit('repository-editor');
try {
  const user = (await kit.call(null, '/api/join', 'POST', { name: 'Alex', role: 'PG' })).body;
  const project = (await kit.call(user.token, '/api/projects', 'POST', { name: 'Demo' })).body.id;
  const endpoint = '/api/projects/' + encodeURIComponent(project) + '/repo';
  const items = [
    { name: 'Frontend', url: 'https://github.com/example/web', branch: 'main', primary: true },
    { name: 'Backend', url: 'https://github.com/example/api', branch: 'stable', primary: false },
  ];
  assert.equal((await kit.call(user.token, endpoint, 'PUT', { items })).status, 200);
  const { login, js, cdp } = await kit.browser(1280, 850);
  async function screenshot(name) {
    if (!process.env.SHOT_DIR) return;
    fs.mkdirSync(process.env.SHOT_DIR, { recursive: true });
    const image = await cdp('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(process.env.SHOT_DIR, name + '.png'), Buffer.from(image.result.data, 'base64'));
  }
  const click = async selector => {
    const query = 'document.querySelector(' + JSON.stringify(selector) + ')';
    await until(() => js('!!' + query), 12000, selector);
    await js(query + '.click();true');
  };
  for (const lang of ['zh', 'en']) {
    await login(user.token);
    await js('localStorage.setItem("aigile-lang",' + JSON.stringify(lang) + ');true');
    await login(user.token);
    await click('.sidebar [data-proj="' + project + '"]');
    await click('.ph-gear[data-pset="' + project + '"]');
    await click('[data-settings-section="repositories"]');
    await until(() => js("document.querySelectorAll('.repo-row').length === 2"), 8000, 'two repositories');
    if (lang === 'en') await until(() => js("document.querySelector('.repo-primary span').textContent === 'Primary'"), 5000, 'English');
    for (const width of [1280, 375]) {
      await cdp('Emulation.setDeviceMetricsOverride', { width, height: 850, deviceScaleFactor: 1, mobile: false });
      const layoutWidths = await js("(() => { const f=document.querySelector('#repo-form');return [f.clientWidth,f.scrollWidth, ...[...f.querySelectorAll('*')].filter(e=>e.getBoundingClientRect().right>f.getBoundingClientRect().right+1).map(e=>[e.className,e.getBoundingClientRect().right]).slice(0,8)]; })()");
      assert.ok(layoutWidths[1] <= layoutWidths[0] + 1, 'repository editor fits at ' + width + ': ' + JSON.stringify(layoutWidths));
      const keyUi = await js(`(() => {
        const row = document.querySelector('.repo-row');
        const lbl = row.querySelector('.repo-key-label');
        const inp = row.querySelector('input[name=readKey]');
        const st = row.querySelector('.repo-keyclear');
        const lr = lbl.getBoundingClientRect(), ir = inp.getBoundingClientRect();
        return { text: lbl.textContent.trim(), above: lr.height > 10 && lr.bottom <= ir.top + 1, status: st ? st.textContent.trim() : null };
      })()`);
      assert.equal(keyUi.text, lang === 'en' ? 'Read key' : '讀取金鑰');
      assert.ok(keyUi.above, 'read key label above input at ' + width);
      assert.equal(keyUi.status, '', 'no misleading 未設定 at ' + width);
      assert.ok(await js("!!document.querySelector('.settings-panel #repo-form')"));
      if (width === 375) {
        const layout = await js(`(() => {
          const row = document.querySelector('.repo-row');
          const input = name => row.querySelector('input[name=' + name + ']');
          return {
            clipped: [...row.querySelectorAll('.field > span')].every(label => getComputedStyle(label).clipPath === 'inset(50%)'),
            placeholders: ['name', 'url', 'branch'].map(name => input(name).placeholder),
            stacked: input('url').getBoundingClientRect().bottom <= input('branch').getBoundingClientRect().top
          };
        })()`);
        assert.ok(layout.clipped && layout.stacked);
        assert.deepEqual(layout.placeholders, [lang === 'en' ? 'Name' : '名稱', 'https://github.com/org/repo', 'main']);
      }
      await screenshot(lang + '-' + width);
    }
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1280, height: 850, deviceScaleFactor: 1, mobile: false });
    await js(`(() => {
      const inp = document.querySelector('.repo-row input[name=readKey]');
      inp.focus();
      inp.value = 'ghp_fakeDraftKey495';
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    const wantPending = lang === 'en' ? 'Applies after saving' : '儲存後生效';
    await until(() => js("document.querySelector('.repo-row .repo-keyclear')?.textContent.trim() === " + JSON.stringify(wantPending)), 5000, 'pending read key status');
    assert.ok(await js("document.activeElement === document.querySelector('.repo-row input[name=readKey]')"), 'typing readKey preserves input focus');
    await js(`(() => {
      const inp = document.querySelector('.repo-row input[name=readKey]');
      inp.value = '';
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    await until(() => js("document.querySelector('.repo-row .repo-keyclear')?.textContent.trim() === ''"), 5000, 'cleared draft status');
  }
  await js("Promise.all(document.querySelector('.settings-panel').getAnimations().map(animation => animation.finished))");
  const grips = await js("Array.from(document.querySelectorAll('.repo-grip'), el => { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })");
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', ...grips[0], button: 'left', clickCount: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', ...grips[1], buttons: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', ...grips[1], button: 'left', clickCount: 1 });
  assert.equal(await js("document.querySelector('.repo-name input').value"), 'Backend');
  await js("document.querySelector('.repo-grip').focus();true");
  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowDown' });
  assert.equal(await js("document.querySelector('.repo-name input').value"), 'Frontend');
  await js("document.querySelectorAll('.repo-grip')[1].focus();true");
  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowUp' });
  assert.equal(await js("document.querySelector('.repo-name input').value"), 'Backend');
  await click('[data-row="0"] [data-primary]');
  await click('[data-row="0"] [data-remove]');
  assert.equal(await js("document.querySelector('.repo-row input[name=name]').value"), 'Frontend');
  assert.ok(await js("!!document.querySelector('.repo-row [data-primary]:checked')"));
  await js("const inp=document.querySelector('.repo-row input[name=readKey]');inp.value='ghp_fakeSavedKey495';inp.dispatchEvent(new Event('input',{bubbles:true}));true");
  const holdProjectList = () => js("(() => { const fetchNow = window.fetch; window.fetch = (url, options) => { if (!String(url).endsWith('/api/projects') || (options?.method && options.method !== 'GET')) return fetchNow(url, options); window.fetch = fetchNow; return new Promise(resolve => { window.releaseProjectList = () => { delete window.releaseProjectList; resolve(fetchNow(url, options)); }; }); }; return true; })()");
  const waitForRefresh = () => until(() => js("typeof window.releaseProjectList === 'function'"), 10000, 'save waiting for project list');
  const releaseRefresh = () => js("window.releaseProjectList();true");
  await holdProjectList();
  await click('[data-settings-save]');
  await waitForRefresh();
  assert.equal(await js("document.querySelector('[data-settings-save]').disabled"), true);
  await releaseRefresh();
  await until(async () => {
    const repo = (await kit.call(user.token, '/api/projects')).body.items.find(p => p.id === project)?.repositories;
    return repo?.length === 1 && repo[0].hasReadKey === true;
  }, 10000, 'persisted removal and read key');
  await until(() => js("!!document.querySelector('.repo-row [data-clear-key]') && document.querySelector('.repo-row .repo-keyclear > span')?.textContent.trim() === 'Set'"), 8000, 'saved read key status');
  await js("document.querySelector('.repo-name input').value='Draft'; document.querySelector('.repo-name input').dispatchEvent(new Event('input',{bubbles:true})); true");
  await click('[data-settings-cancel]');
  await click('.confirm-root [data-ok]');
  await until(() => js("document.querySelector('.repo-name input').value === 'Frontend'"));
  const single = (await kit.call(user.token, '/api/projects', 'POST', { name: 'Docs' })).body.id;
  const docsUrl = 'https://github.com/example/docs';
  await kit.call(user.token, '/api/projects/' + single + '/repo', 'PUT', { url: docsUrl });
  await kit.call(user.token, endpoint, 'PUT', { items });
  await login(user.token, '/admin/projects');
  await until(() => js("document.querySelectorAll('a.pm-url').length >= 3"), 10000, 'repository table');
  assert.equal(await js("document.querySelector('a.pm-url[href$=\"/web\"]').textContent"), 'Frontend');
  assert.equal(await js("document.querySelector('a.pm-url[href$=\"/api\"]').textContent"), 'Backend');
  assert.equal(await js("document.querySelector('a.pm-url[href$=\"/docs\"]').textContent"), 'github.com/example/docs');
  await screenshot('en-table-1280');
  const openAdminRepo = async () => {
    await click('[data-pm-more="' + project + '"]');
    await click('[data-pm-repo="' + project + '"]');
    await until(() => js("!!document.querySelector('#modal-root #repo-form')"), 8000, 'admin repository editor');
  };
  const adminSave = '#modal-root button[form="repo-form"][type="submit"]';
  const adminClose = '#modal-root .modal [data-close]';
  await openAdminRepo();
  await js("const key = document.querySelector('#modal-root input[name=readKey]'); key.value = 'ghp_fakeAdminKey'; key.dispatchEvent(new Event('input', {bubbles:true})); true");
  await holdProjectList();
  await click(adminSave);
  await waitForRefresh();
  assert.equal(await js("!!document.querySelector('#modal-root #repo-form')"), true, 'admin editor waits for the project list');
  await releaseRefresh();
  await until(() => js("!document.querySelector('#modal-root #repo-form')"), 10000, 'admin save finished');
  await openAdminRepo();
  await until(() => js("!!document.querySelector('#modal-root [data-clear-key]')"), 8000, 'refreshed read key status');
  await holdProjectList();
  await click(adminSave);
  await waitForRefresh();
  await click(adminClose);
  await openAdminRepo();
  await js("window.reopenedRepoForm = document.querySelector('#modal-root #repo-form'); window.earlierSaveFinished = false; const toastObserver = new MutationObserver(() => { window.earlierSaveFinished = true; toastObserver.disconnect(); }); toastObserver.observe(document.querySelector('#toast'), {childList:true}); true");
  await releaseRefresh();
  await until(() => js('window.earlierSaveFinished'), 10000, 'earlier admin save finished');
  assert.equal(await js("document.querySelector('#modal-root #repo-form') === window.reopenedRepoForm"), true, 'earlier save kept the reopened editor');
  await click(adminClose);
  assert.equal(await js("getComputedStyle(document.querySelector('.repo-names')).whiteSpace"), 'nowrap');
  assert.equal(await js("document.querySelector('.repo-names').title"), 'Frontend · Backend');
  const reviewer = (await kit.call(null, '/api/join', 'POST', { name: 'Sam', role: 'PG' })).body.participant.participantId;
  await kit.call(user.token, '/api/participants/' + reviewer + '/projects', 'PUT', { projects: [project] });
  await kit.call(user.token, '/api/projects/' + project + '/review-settings', 'PUT', { cards: 'all', who: 'any' });
  const card = (await kit.call(user.token, '/api/cards', 'POST', { project, title: 'Update project settings', requestId: 'settings' })).body;
  const review = await kit.call(user.token, '/api/cards/' + card.cardId + '/review-request', 'POST', {
    reviewerId: reviewer, version: '1234567890abcdef', branch: 'settings', note: 'Check repository selection', repo: 'Backend',
  });
  assert.equal(review.status, 200, JSON.stringify(review.body));
  const projects = (await kit.call(user.token, '/api/projects')).body.items;
  const slug = projects.find(p => p.id === project).slug;
  await login(user.token, '/p/' + encodeURIComponent(slug) + '/work');
  await click('[data-card="' + card.cardId + '"]');
  await click('#card-drawer .repo-compare summary');
  await js("document.querySelector('#card-drawer .repo-compare').scrollIntoView({block:'center'});true");
  assert.equal(await js("document.querySelectorAll('#card-drawer .repo-compare[open] a').length"), 2);
  await until(() => js("document.querySelector('.repo-compare a').textContent.includes('Primary')"), 5000, 'primary label translated');
  await screenshot('en-compare-1280');
  console.log('repository editor test passed');
} finally { await kit.stop(); }
