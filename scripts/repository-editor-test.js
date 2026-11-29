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
    await click('[data-pset-act="repo"]');
    await until(() => js("document.querySelectorAll('.repo-row').length === 2"), 8000, 'two repositories');
    if (lang === 'en') await until(() => js("document.querySelector('.repo-primary span').textContent === 'Primary'"), 5000, 'English');
    for (const width of [1280, 375]) {
      await cdp('Emulation.setDeviceMetricsOverride', { width, height: 850, deviceScaleFactor: 1, mobile: false });
      assert.ok(await js("document.querySelector('#repo-form').scrollWidth <= document.querySelector('#repo-form').clientWidth + 1"));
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
      if (width === 1280) assert.equal(await js("document.querySelector('.modal:has(#repo-form)').offsetWidth"), 640);
      if (width === 375) {
        const layout = await js(`(() => {
          const row = document.querySelector('.repo-row');
          const input = name => row.querySelector('input[name=' + name + ']');
          return {
            clipped: [...row.querySelectorAll('.field > span')].every(label => getComputedStyle(label).clipPath === 'inset(50%)'),
            placeholders: ['name', 'url', 'branch'].map(name => input(name).placeholder),
            sameLine: input('url').getBoundingClientRect().top === input('branch').getBoundingClientRect().top
          };
        })()`);
        assert.ok(layout.clipped && layout.sameLine);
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
  await js("Promise.all(document.querySelector('.modal').getAnimations().map(animation => animation.finished))");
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
  // 專案清單晚一點回來（CI 的 macOS 常這樣）：存完要等專案資料更新才關視窗，馬上重開才看得到剛存的讀取金鑰
  await js("(() => { const of = window.fetch; window.__slowProjects = 0; window.fetch = (u, o) => { if (!String(u).includes('/api/projects') || (o && o.method && o.method !== 'GET')) return of(u, o); window.__slowProjects++; return new Promise(r => setTimeout(r, 800)).then(() => of(u, o)).finally(() => { window.__slowProjects--; }); }; return true; })()"); // __slowProjects：還在等的專案清單請求數
  await click('button[form="repo-form"][type="submit"]');
  await until(() => js("!document.querySelector('#modal-root .modal')"), 10000, 'saved and closed'); // 存完、專案資料更新後才關，關了再重開
  await until(async () => {
    const repo = (await kit.call(user.token, '/api/projects')).body.items.find(p => p.id === project)?.repositories;
    return repo?.length === 1 && repo[0].hasReadKey === true;
  }, 10000, 'persisted removal and read key');
  await click('.ph-gear[data-pset="' + project + '"]');
  await click('[data-pset-act="repo"]');
  await until(() => js("!!document.querySelector('.repo-row [data-clear-key]') && document.querySelector('.repo-row .repo-keyclear > span')?.textContent.trim() === 'Set'"), 8000, 'saved read key status');
  await click('.modal [data-close]');
  // 存檔還在等專案清單時按取消、再開一次：舊的存檔回來只關自己那個視窗，不關新開的
  await click('.ph-gear[data-pset="' + project + '"]');
  await click('[data-pset-act="repo"]');
  await until(() => js("!!document.querySelector('#modal-root #repo-form')"), 8000, 'repo editor open');
  await click('button[form="repo-form"][type="submit"]');
  await until(() => js('window.__slowProjects > 0'), 8000, 'save waiting for the project list');
  await click('.modal [data-close]');
  await click('.ph-gear[data-pset="' + project + '"]');
  await click('[data-pset-act="repo"]');
  await until(() => js("!!document.querySelector('#modal-root #repo-form')"), 8000, 'reopened repo editor');
  await until(() => js('window.__slowProjects === 0'), 8000, 'earlier save finished');
  assert.ok(await js("!!document.querySelector('#modal-root #repo-form')"), 'the earlier save did not close the reopened editor');
  await click('.modal [data-close]');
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
