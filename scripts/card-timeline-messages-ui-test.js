import assert from 'node:assert/strict';
import { findBrowser, startKit, until } from './browser-kit.js';

if (!findBrowser()) { console.log('Card timeline test skipped: Chrome or Edge unavailable'); process.exit(0); }
const kit = await startKit('card-timeline-messages');
try {
  const ok = result => { assert.ok(result.status < 300, JSON.stringify(result)); return result.body; };
  const owner = ok(await kit.call(null, '/api/join', 'POST', { name: '時間軸測試', role: 'PO' }));
  const project = ok(await kit.call(owner.token, '/api/projects')).items[0];
  const create = (title, requestId) => kit.call(owner.token, '/api/cards', 'POST', { title, project: project.id, requestId });
  const card = ok(await create('關聯超過二十則的卡', 'timeline-primary'));
  const other = ok(await create('另一張卡', 'timeline-other'));
  const messages = [];
  for (let i = 0; i < 27; i++) {
    const text = `Timeline fixture ${String(i).padStart(2, '0')}`;
    const message = ok(await kit.call(owner.token, '/api/messages', 'POST', { project: project.id, cardId: card.cardId, requestId: `timeline-${i}`, text }));
    messages.push({ id: message.messageId, text });
  }
  const detail = ok(await kit.call(owner.token, `/api/cards/${card.cardId}`));
  assert.equal(detail.messageIds.length, messages.length);
  const ids = messages.map(m => m.id), first = ids[0], last = ids.at(-1);
  const en = process.env.CARD_TIMELINE_EN === '1';
  const language = en ? 'en' : 'zh';
  const { cdp, js, login } = await kit.browser(1280, 900);
  await cdp('Page.enable');
  const injection = await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `(${(ids, first, last, language) => {
    const linked = new Set(ids), nativeFetch = window.fetch.bind(window);
    const requests = window.timelineRequests = {};
    localStorage.setItem('aigile-lang', language);
    window.fetch = async (input, init) => {
      const url = new URL(typeof input === 'string' ? input : input.url, location.href);
      if (url.pathname === '/api/messages' && (init?.method || 'GET') === 'GET') {
        const result = await nativeFetch(input, init);
        if (!result.ok) return result;
        const body = await result.json();
        // Keep global message loads out of the test. The card must fetch its own links.
        if (Array.isArray(body.items)) body.items = body.items.filter(item => !linked.has(item.messageId));
        return Response.json(body);
      }
      const id = url.pathname.slice('/api/messages/'.length);
      if (!url.pathname.startsWith('/api/messages/') || !linked.has(id)) return nativeFetch(input, init);
      requests[id] = (requests[id] || 0) + 1;
      if (id === first && requests[id] === 1) {
        await new Promise(resolve => { window.releaseTimeline = resolve; });
        return Response.json({ error: { code: 'TEMPORARY', message: 'fixture error' } }, { status: 503 });
      }
      if (id === last) return Response.json({ error: { code: 'NOT_FOUND', message: 'fixture unavailable' } }, { status: 404 });
      return nativeFetch(input, init);
    };
  }})(${JSON.stringify(ids)}, ${JSON.stringify(first)}, ${JSON.stringify(last)}, ${JSON.stringify(language)});` });
  assert.ok(injection.result?.identifier, JSON.stringify(injection));
  const selector = id => `[data-card="${id}"]`;
  const click = sel => js(`(() => { const button = document.querySelector(${JSON.stringify(sel)}); if (!button) return false; button.click(); return true; })()`);
  const timeline = () => js("document.querySelector('#card-drawer .timeline')?.innerText || ''");
  const fullButton = '#card-drawer [data-act="log-all"]';
  const retry = id => `#card-drawer [data-tl-retry="${id}"]`;
  const rendered = () => js("new Set([...document.querySelectorAll('#card-drawer .timeline [data-jump-msg]')].map(e => e.dataset.jumpMsg)).size");
  await login(owner.token, `/p/${encodeURIComponent(project.slug)}/work`);
  await until(() => click(selector(card.cardId)), 15000, 'open primary card');
  try {
    await until(() => js('!!window.releaseTimeline && !!document.querySelector("#card-drawer .timeline")'), 10000, 'open drawer while a request is pending');
  } catch (error) {
    const diagnostic = await js(`({path: location.pathname, card: document.querySelector('#drawer-title')?.textContent, requested: Object.keys(window.timelineRequests || {}).length})`);
    throw new Error(`${error.message} ${JSON.stringify(diagnostic)}`, { cause: error });
  }
  assert.match(await timeline(), en ? /Loading message/ : /訊息載入中/);
  assert.equal(await click(fullButton), true);
  await js('window.releaseTimeline(); true');
  await until(async () => (await rendered()) === 25 && await js(`!!document.querySelector(${JSON.stringify(retry(last))})`), 15000, 'load all messages in multiple batches');
  const settled = await timeline();
  assert.match(settled, /Timeline fixture 25/);
  assert.match(settled, en ? /Could not load the message/ : /訊息載入失敗/);
  assert.match(settled, en ? /This message was deleted or is unavailable/ : /訊息已刪除或無法查看/);
  assert.doesNotMatch(settled, en ? /Loading message/ : /訊息載入中/);

  assert.equal(await click(retry(first)), true);
  await until(async () => (await rendered()) === 26, 8000, 'retry the temporary error');
  assert.equal(await js(`window.timelineRequests[${JSON.stringify(first)}]`), 2);
  await js("document.querySelector('#card-drawer .timeline li:last-child').scrollIntoView(); true");
  assert.match(await timeline(), /Timeline fixture 00/);
  assert.equal(await click(selector(other.cardId)), true);
  await until(() => js("document.querySelector('#drawer-title')?.textContent.includes('另一張卡')"), 8000, 'switch cards');
  assert.doesNotMatch(await timeline(), /Timeline fixture/);
  console.log('Card timeline message loading and retry passed');
} finally { await kit.stop(); }
