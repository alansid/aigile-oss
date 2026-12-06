// 專案設定「連線與腳本」：流程的通知和自動步驟連到哪些外部網址、能跑哪幾支腳本
// - 第一次打開給四張卡選；新增分四步（想接什麼 → 連到哪裡 → 什麼時候送 → 送什麼內容）；點一列開右邊抽屜
// - 秘密（金鑰、密碼、標頭值）存了就看不到，一律 ••••；一般成員只看名稱、類型、什麼時候用、狀態
// - 腳本只能由電腦主人在本機登記，這裡只看不能新增
(() => {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const svg = d => `<svg class="ui-ico" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${d}</svg>`;
  const I = {
    link: svg('<path d="M9 15 15 9"/><path d="M11 6l1-1a4 4 0 0 1 6 6l-1 1"/><path d="M13 18l-1 1a4 4 0 0 1-6-6l1-1"/>'), pc: svg('<rect x="3" y="5" width="18" height="11" rx="2"/><path d="M8 20h8M12 16v4"/>'),
    chat: svg('<path d="M4 5h16v11H8l-4 4z"/>'), bolt: svg('<path d="M13 3 5 14h6l-1 7 8-11h-6z"/>'), gear: svg('<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2"/>'),
    send: svg('<path d="M4 12 20 4l-6 16-3-7z"/>'), more: svg('<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>'), x: svg('<path d="M6 6l12 12M18 6 6 18"/>'),
  };
  const URL_CODES = new Set(['BAD_URL', 'NEED_HTTPS', 'BLOCKED', 'HOSTED_PRIVATE', 'SELF_URL', 'HTTP_CONFIRM', 'UNREACHABLE_HOST']);
  const BAD_HEADERS = ['host', 'content-length', 'content-type', 'transfer-encoding', 'connection', 'cookie', 'set-cookie', 'authorization', 'proxy-authorization', 'upgrade', 'te', 'trailer', 'keep-alive', 'expect', 'x-aigile-run', 'x-aigile-signature', 'x-aigile-timestamp'];
  const FIELDS = ['card', 'step', 'event', 'status', 'link', 'at', 'title', 'owner', 'doer', 'message'], DEF_FIELDS = ['card', 'step', 'event', 'status', 'link', 'at'];
  const EVS = ['start', 'done', 'back', 'stuck'];
  const isHttp = u => /^\s*http:/i.test(u);
  const hostOf = u => { try { return new URL(String(u).trim()).host; } catch { return ''; } };
  const dist = (a, b) => { const d = Array.from({ length: b.length + 1 }, (_, i) => i); for (let i = 1; i <= a.length; i++) { let p = d[0]; d[0] = i; for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, p + (a[i - 1] === b[j - 1] ? 0 : 1)); p = t; } } return d[b.length]; };
  const scopeText = (t, T) => ({ builtin: T('內建', 'Built in'), platform: T('平台', 'Platform'), project: T('本專案', 'This project') })[t.scope];
  const purposeText = (kind, T) => ({ notify: T('送通知', 'Send notifications'), act: T('請它做事', 'Run an action'), any: T('都可以', 'Either') })[kind];
  const authText = T => ({ none: T('不用', 'None'), bearer: T('金鑰', 'Key'), basic: T('帳號密碼', 'User + password'), header: T('自訂標頭', 'Custom header'), hmac: T('簽章 HMAC', 'HMAC signature') });

  function templateTable(items, own, T) {
    const AUTH = authText(T);
    return `<div class="fa-template-table"><table><thead><tr><th>${T('範本', 'Template')}</th><th>${T('驗證方式', 'Authentication')}</th><th>${T('用在', 'Used by')}</th><th class="fa-acts"><span class="sr-only">${T('操作', 'Actions')}</span></th></tr></thead>
      <tbody>${[...items].sort((a, b) => (a.scope === 'builtin') - (b.scope === 'builtin')).map(t => `<tr><td><div class="fa-main"><span class="fa-ic" aria-hidden="true">${esc(t.name.slice(0, 1))}</span><div><b data-nt>${esc(t.name)}</b> <span class="pill-tag ${t.scope === 'builtin' ? 'grey' : 'blue'}">${scopeText(t, T)}</span><div class="muted small">${purposeText(t.kind, T)}${t.host || t.url ? ' · ' + esc(t.host || hostOf(t.url)) : ''}</div></div></div></td>
        <td>${['slack', 'discord', 'teams'].includes(t.id) ? T('網址本身就是金鑰', 'The URL carries the key') : AUTH[t.auth] || T('五種都能選', 'Any authentication')}</td><td>${t.usedBy?.length ? `<details><summary>${T(`${t.usedBy.length} 條連線`, `${t.usedBy.length} connections`)}</summary>${t.usedBy.map(c => `<div data-nt>${esc(c.name)}</div>`).join('')}</details>` : '—'}</td>
        <td class="fa-acts">${t.scope === own ? `<button type="button" class="btn small" data-fa-tpl-action="edit" data-id="${esc(t.id)}">${T('改', 'Edit')}</button> <button type="button" class="btn small danger-outline" data-fa-tpl-action="delete" data-id="${esc(t.id)}"${t.usedBy?.length ? ` disabled aria-describedby="fa-tpl-used-${esc(t.id)}"` : ''}>${T('刪除', 'Delete')}</button>
          ${t.usedBy?.length ? `<div class="muted small" id="fa-tpl-used-${esc(t.id)}">${T(`還有 ${t.usedBy.length} 條連線在用`, `Still used by ${t.usedBy.length} connection(s)`)}</div>` : ''}` : `<button type="button" class="btn small" data-fa-tpl-action="copy" data-id="${esc(t.id)}">${T('複製', 'Copy')}</button>`}</td></tr>`).join('')}</tbody></table></div>`;
  }
  function editTemplate(t, edit, endpoint, kit, saved) {
    const { T, openModal, closeModal, api } = kit, a = authText(T), body = t?.body || { mode: 'fields', fields: DEF_FIELDS };
    const options = (items, value) => Object.entries(items).map(([k, n]) => `<option value="${k}"${value === k ? ' selected' : ''}>${esc(n)}</option>`).join('');
    const box = openModal(edit ? T('修改範本', 'Edit template') : T('新增範本', 'Add template'), `<form class="stack fa-template-form">
      <label>${T('名稱', 'Name')}<input name="name" required maxlength="40" value="${esc(t ? edit ? t.name : t.name + T('（副本）', ' (copy)') : '')}"></label>
      <label>${T('用途', 'Purpose')}<select name="kind">${options(Object.fromEntries(['notify', 'act', 'any'].map(k => [k, purposeText(k, T)])), t?.kind || 'notify')}</select></label>
      <label>${T('網址格式', 'URL pattern')}<input name="url" required maxlength="1000" spellcheck="false" placeholder="https://example.com/job/{名稱}" value="${esc(t?.url || '')}"></label>
      <p class="muted small">${T('主機固定。用 {名稱} 標出建連線時要填的格子。金鑰或密碼一律在建連線時填。', 'Use {name} for values entered when creating a connection. Keep the host fixed. Enter credentials only when making the connection.')}</p>
      <label>${T('驗證方式', 'Authentication')}<select name="auth">${options(a, t?.auth || 'none')}</select></label>
      <label data-fa-tpl-header>${T('標頭名稱', 'Header name')}<input name="header" maxlength="64" value="${esc(t?.header || '')}"></label>
      <label>${T('預設送出內容', 'Default content')}<select name="mode">${options({ fields: T('勾欄位', 'Pick fields'), text: T('一行文字', 'One line of text'), json: 'JSON' }, body.mode)}</select></label>
      <div class="fa-fields" data-fa-tpl-fields>${FIELDS.map(k => `<label class="chk"><input type="checkbox" name="field" value="${k}"${(body.fields || DEF_FIELDS).includes(k) ? ' checked' : ''}> {{${k}}}</label>`).join('')}</div>
      <label data-fa-tpl-content>${T('內容', 'Content')}<textarea rows="3" spellcheck="false" name="content">${esc(body.text || '')}</textarea></label>
      <label class="chk"><input type="checkbox" name="allow"${t?.allowBodyEdit ? ' checked' : ''}> ${T('建連線的人可以改送出內容', 'Allow editing the outgoing content')}</label>
      ${edit && t.usedBy?.length ? `<p class="fa-warn">${T(`有 ${t.usedBy.length} 條連線使用這個範本。現有連線會保留原設定，直到負責人測試並換版。`, 'Existing connections keep their settings until their owner tests and upgrades.')}</p>` : ''}
      <p class="error" role="alert"></p><div class="row"><button type="button" class="btn" data-close>${T('取消', 'Cancel')}</button><button class="btn primary" type="submit">${T('存範本', 'Save template')}</button></div></form>`, { size: 'form' });
    const form = box.querySelector('form');
    const show = () => {
      const d = form.elements;
      form.querySelector('[data-fa-tpl-header]').hidden = d.auth.value !== 'header';
      form.querySelector('[data-fa-tpl-fields]').hidden = d.mode.value !== 'fields';
      form.querySelector('[data-fa-tpl-content]').hidden = d.mode.value === 'fields';
    };
    form.addEventListener('change', show);
    show();
    form.onsubmit = async e => {
      e.preventDefault();
      const fd = new FormData(form), mode = fd.get('mode'), btn = form.querySelector('[type=submit]');
      const payload = { name: fd.get('name'), kind: fd.get('kind'), url: fd.get('url'), auth: fd.get('auth'), header: fd.get('header'),
        allowBodyEdit: fd.has('allow'), body: mode === 'fields' ? { mode, fields: fd.getAll('field') } : { mode, text: fd.get('content') } };
      if (edit) payload.revision = t.revision;
      btn.disabled = true;
      try { await api(endpoint + (edit ? '/' + encodeURIComponent(t.id) : ''), { method: edit ? 'PUT' : 'POST', body: payload }); closeModal(); await saved(); }
      catch (error) { form.querySelector('[role=alert]').textContent = error.message; btn.disabled = false; }
    };
  }
  async function templateAction(button, items, endpoint, kit, saved) {
    const { T, api, confirmDialog } = kit;
    const t = items.find(x => x.id === button.dataset.id), action = button.dataset.faTplAction;
    if (action !== 'delete') return editTemplate(t, action === 'edit', endpoint, kit, saved);
    if (!t || !await confirmDialog({ title: T('刪除範本？', 'Delete template?'), message: esc(t.name), confirmText: T('刪除範本', 'Delete template'), danger: true })) return;
    await api(endpoint + '/' + encodeURIComponent(t.id), { method: 'DELETE' });
    await saved();
  }
  async function openPlatformTemplates(host, kit) {
    const endpoint = '/api/flow-ext/templates', { T, api, toast } = kit;
    let items;
    const draw = async () => {
      ({ items } = await api(endpoint));
      if (host.isConnected) host.innerHTML = `<button type="button" class="btn small primary" data-fa-tpl-action="new">${T('＋ 新增全平台範本', '+ Add platform template')}</button>${templateTable(items, 'platform', T)}`;
    };
    host.onclick = async e => {
      const button = e.target.closest('[data-fa-tpl-action]');
      if (button) try { await templateAction(button, items, endpoint, kit, draw); } catch (error) { toast(error.message); }
    };
    await draw();
  }

  // kit：app.js 給的共用工具；onCount(幾條連線) 更新左欄摘要
  async function open({ host, pj, origin, cli, kit, onCount = () => {}, forStep = null, onCreated }) {
    const { api, T, toast, confirmDialog, openModal, closeModal, copyText, fmtTime, people } = kit;
    const KEPT = T('網址含金鑰，存了就不再顯示；留空沿用原本的，要換才貼新的。', 'The URL contains a key, so it is not shown after saving. Leave blank to keep it; paste a new one only to change it.');
    const shownUrl = c => c.urlHint || c.host || '';
    const base = '/api/projects/' + encodeURIComponent(pj) + '/flow-ext';
    const EV = { start: T('開始', 'starts'), done: T('做完', 'done'), back: T('被退回', 'sent back'), stuck: T('卡住', 'stuck') };
    const FIELD = { card: T('卡號', 'Card'), step: T('步驟', 'Step'), event: T('事件', 'Event'), status: T('狀態', 'Status'), link: T('卡片連結', 'Card link'), at: T('時間', 'Time'), title: T('標題', 'Title'), owner: T('負責人', 'Owner'), doer: T('誰做的', 'Done by'), message: T('訊息內文', 'Message text') };
    const AUTH = authText(T);
    const PRESETS = {
      chat: { kind: 'notify', icon: I.chat, name: T('聊天軟體通知', 'Chat notifications'), note: 'Slack、Discord', body: { mode: 'text', text: T('{{card}}「{{step}}」{{event}} {{link}}', '{{card}} "{{step}}" {{event}} {{link}}') } },
      tool: { kind: 'notify', icon: I.bolt, name: T('自動化工具', 'Automation tools'), note: 'n8n、Zapier、Make', body: { mode: 'fields', fields: DEF_FIELDS } },
      act: { kind: 'act', icon: I.send, name: T('請外面的系統做事', 'Ask a system to do work'), note: T('CI、部署、測試機', 'CI, deploys, test rigs'), body: { mode: 'fields', fields: DEF_FIELDS } },
      custom: { kind: 'notify', icon: I.gear, name: T('全部自己設定', 'Set up everything'), note: T('任何 webhook 或 API', 'Any webhook or API'), body: { mode: 'fields', fields: DEF_FIELDS } },
    };
    let d = await api(base), flows = [], tab = 'conns', sel = null, dtab = 'log', tests = {};
    const logs = new Map(), details = new Map(), logApi = base + '/deliveries';
    let detailId = null;
    const eventNames = {
      'card.created': T('卡片建立', 'Card created'), 'card.status': T('卡片改狀態', 'Card status changed'), 'card.owner': T('卡片換負責人', 'Card reassigned'), 'card.closed': T('卡片結案', 'Card closed'),
      'message.ask': '[需確認]', 'message.blocked': '[受阻]',
      'review.request': T('送審', 'Review requested'), 'review.pass': T('審查通過', 'Review passed'), 'review.changes': T('審查退回', 'Changes requested'),
      callback: T('收到外部回報', 'External callback'), test: T('測試', 'Test'), run: T('執行', 'Run'), ...EV,
    };
    const loadFlows = async () => { try { const w = await api('/api/projects/' + encodeURIComponent(pj) + '/workflow'); flows = (w.flows || []).filter(f => f.steps?.some(s => s.version === 2)); } catch { flows = []; } };
    await loadFlows();
    if (host && !host.isConnected) return;
    const can = () => d.canManage;
    const stepName = (id, flow) => { for (const f of flows) if (!flow || f.id === flow) { const s = f.steps.find(x => x.id === id); if (s) return s.name; } return T('（已刪掉的步驟）', '(deleted step)'); };
    // 什麼時候用：連線勾的事件＋流程步驟上指到它的通知；請它做事＝哪幾步交給它
    function uses(c) {
      const out = [];
      for (const e of c.subscriptions || []) out.push({ s: eventNames[e], full: eventNames[e] });
      for (const e of c.events || []) out.push({ s: `${e.step === '*' ? T('任何一步', 'Any step') : stepName(e.step, e.flow)} ${EV[e.ev]}`, full: `${e.flow ? (flows.find(f => f.id === e.flow)?.name || '') + ' › ' : ''}${e.step === '*' ? T('任何一步', 'Any step') : stepName(e.step, e.flow)} ${EV[e.ev]}` });
      for (const f of flows) for (const s of f.steps) {
        for (const h of s.hooks || []) if (h.to?.kind === 'conn' && h.to.id === c.id) out.push({ s: `${s.name} ${EV[h.ev] || h.ev}`, full: `${f.name} › ${s.name} ${EV[h.ev] || h.ev}` });
        if (s.auto?.type === 'api' && s.auto.conn === c.id) out.push({ s: s.name, full: `${f.name} › ${s.name}${T('（自動步驟）', ' (automatic step)')}` });
      }
      return out;
    }
    const kindText = c => c.kind === 'act' ? T('請它做事', 'Does work') : c.kind === 'notify' ? T('送通知', 'Notifications') : T('送通知／請它做事', 'Notifications / work');
    const ago = iso => { const m = Math.round((Date.now() - Date.parse(iso)) / 60000); return m < 1 ? T('剛剛', 'just now') : m < 60 ? T(`${m} 分鐘前`, `${m} min ago`) : fmtTime(iso); };
    function statusHtml(c) {
      if (!c.enabled) return { cls: 'off', main: T('已暫停', 'Paused'), sub: c.paused ? (c.paused.auto ? T('一直失敗，自動暫停', 'Kept failing; paused automatically') : T(`${c.paused.by} ${fmtTime(c.paused.at).split(' ')[0]} 關的`, `Paused by ${c.paused.by} on ${fmtTime(c.paused.at).split(' ')[0]}`)) : '' };
      const s = c.status || { state: 'new' };
      if (s.state === 'new') return { cls: 'new', main: T('還沒送過', 'Not used yet'), sub: '' };
      if (s.state === 'fail') return { cls: 'fail', main: T('送不出去', 'Failing'), sub: can() ? `${ago(s.at)} · ${s.error || ''}` : T('已通知管理員', 'The admins were told') };
      return { cls: 'ok', main: T('正常', 'OK'), sub: `${ago(s.at)} · ${T(`今天 ${s.today || 0} 則`, `${s.today || 0} today`)}` };
    }
    const sw = c => `<button type="button" class="switch" role="switch" data-fa-on="${esc(c.id)}" aria-checked="${!!c.enabled}" aria-label="${esc(T('打開這條連線', 'Connection on'))}"><span></span></button>`;
    const chips = c => { const u = uses(c); return u.length ? u.slice(0, 3).map(x => `<span class="fa-chip" title="${esc(x.full)}" data-nt>${esc(x.s)}</span>`).join('') + (u.length > 3 ? `<span class="fa-chip more">+${u.length - 3}</span>` : '') : `<span class="muted small">${esc(T('還沒用', 'Not used'))}</span>`; };
    const rowHtml = c => {
      const st = statusHtml(c);
      return `<li class="fa-row${st.cls === 'fail' ? ' fail' : ''}${sel === c.id ? ' sel' : ''}" data-fa-conn="${esc(c.id)}" tabindex="0" role="button" aria-label="${esc(c.name)}">
        <div class="fa-main"><span class="fa-ic">${c.kind === 'act' ? I.send : I.link}</span><div><b data-nt>${esc(c.name)}</b>${c.insecure && can() ? ` <span class="pill-tag yellow">http</span>` : ''}${c.templateUpdated ? ` <button type="button" class="linklike fa-template-update" data-fa-upgrade="${esc(c.id)}">${T('範本有新版', 'Template update')}</button>` : ''}<div class="muted small">${esc(kindText(c))}${c.host ? ` · <span data-nt>${esc(c.host)}</span>` : ''}${c.template ? ' · ' + esc(c.template.name) : ''}</div></div></div>
        <div class="fa-uses">${chips(c)}</div>
        <div class="fa-st ${st.cls}"><span>${esc(st.main)}</span>${st.sub ? `<span class="muted small" data-nt>${esc(st.sub)}</span>` : ''}</div>
        ${can() ? `<div class="fa-swc">${sw(c)}</div>` : ''}</li>`;
    };
    const toKey = t => (t ? t.kind + (t.id ? ':' + t.id : '') : '');
    const failOptions = () => {
      const list = [['', T('不另外通知', 'Nobody extra')], ['group', T('專案群組', 'Project group')], ...people().map(p => ['person:' + p.id, p.name]), ...d.connections.map(c => ['conn:' + c.id, c.name])];
      const now = toKey(d.failTo);
      if (!list.some(x => x[0] === now)) list.push([now, T('（已離開）', '(no longer here)')]);
      return list.map(([v, n]) => `<option value="${esc(v)}"${v === now ? ' selected' : ''}${/:/.test(v) ? ' data-nt' : ''}>${esc(n)}</option>`).join('');
    };
    const cmd = `${cli} script add ${T('全套測試', 'full-test')} --project ${/\s/.test(pj) ? `"${pj}"` : pj} --site ${origin} node scripts/run-all.js`;
    const presetCards = () => `<div class="fa-presets">${Object.entries(PRESETS).map(([k, p]) => `<button type="button" class="fa-preset" data-fa-preset="${k}"><span class="fa-ic">${p.icon}</span><b>${esc(p.name)}</b><span class="muted small">${esc(p.note)}</span></button>`).join('')}</div>`;

    function listHtml() {
      const cs = d.connections;
      if (!cs.length) return can() ? `<section class="fa-empty-start"><h3>${esc(T('想把流程接到哪裡？', 'Where should the flow connect?'))}</h3>${presetCards()}
          <p class="muted small"><button type="button" class="linklike" data-fa="scripts">${esc(T('要在某台電腦跑腳本？看怎麼登記', 'Run a script on a computer? See how to register it'))}</button></p>
          <p class="fa-nothing">${esc(T('現在什麼都不會送到外面。', 'Nothing is sent outside right now.'))}</p></section>`
        : `<p class="fa-empty">${esc(T('管理員還沒接任何連線。', 'No connections yet.'))}</p>`;
      return `${!d.on ? `<div class="fa-paused" role="status"><b>${esc(T('全部暫停中', 'All paused'))}</b><span>${esc(T('通知不會送；自動步驟會直接改找人處理。', 'Nothing is sent; automatic steps go straight to a person.'))}</span>${can() ? `<button type="button" class="btn small" data-fa="resume">${esc(T('恢復', 'Resume'))}</button>` : ''}</div>` : ''}
        <div class="fa-list-h${can() ? '' : ' ro'}"><span>${esc(T('連線', 'Connection'))}</span><span>${esc(T('什麼時候用', 'Used when'))}</span><span>${esc(T('狀態', 'Status'))}</span>${can() ? '<span></span>' : ''}</div>
        <ul class="fa-list${can() ? '' : ' ro'}">${cs.map(rowHtml).join('')}</ul>
        ${can() ? `<p class="fa-failto"><label>${esc(T('送不出去或卡住時，通知', 'When sending fails or a step is stuck, tell'))} <select data-fa-fail>${failOptions()}</select></label></p>` : ''}`;
    }
    const scriptHtml = s => `<li class="fa-row"><div class="fa-main"><span class="fa-ic">${I.pc}</span><div><b data-nt>${esc(s.name)}</b><div class="muted small"><span data-nt>${esc(s.launcherName)}</span>（<span data-nt>${esc(s.ownerName)}</span>）</div></div></div>
      <div class="fa-st ${s.online ? 'ok' : 'off'}"><span>${s.online ? esc(T('在線', 'Online')) : esc(T('離線', 'Offline'))}</span>${!s.online && s.lastSeenAt ? `<span class="muted small">${esc(T('最後 ', 'last ') + fmtTime(s.lastSeenAt))}</span>` : ''}</div></li>`;
    function scriptsHtml() {
      return `<p class="muted small">${esc(T('腳本只能由電腦的主人在那台電腦登記，網頁不能新增，指令也不會傳上來。', 'Scripts can only be registered on the computer by its owner. Commands never leave that computer.'))}</p>
        ${d.scripts.length ? `<ul class="fa-list ro">${d.scripts.map(scriptHtml).join('')}</ul>` : `<p class="fa-empty">${esc(T('還沒有腳本。請電腦的主人在那台電腦登記。', 'No scripts yet. Ask the computer owner to register one there.'))}</p>`}
        <details class="fa-how"${d.scripts.length ? '' : ' open'}><summary>${esc(T('怎麼登記', 'How to register'))}</summary>
          <p>${esc(T('那台電腦要先用啟動器跟這個站台配對。主人自己開終端機，到要跑的資料夾，照這樣打（名稱、程式換成自己的）：', 'Pair that computer with this site first. The owner opens a terminal in the folder and runs (change the name and program):'))}</p>
          <div class="fa-cmd"><code data-nt>${esc(cmd)}</code><button type="button" class="btn small" data-fa="copy">${esc(T('複製', 'Copy'))}</button></div>
          <p class="muted small">${esc(T('跑的是資料夾裡當下的程式：能改那個資料夾的人或 AI，等於能決定跑什麼。', 'It runs whatever is in that folder at the time: anyone who can edit the folder decides what runs.'))}</p></details>`;
    }
    // ---- 抽屜 ----
    const testBox = t => !t ? '' : t.ok ? `<div class="fa-test ok" role="status">✓ ${esc(T('對方收到了', 'Delivered'))} · ${esc(t.status)} OK · ${esc((t.ms / 1000).toFixed(1))} ${esc(T('秒', 's'))}${reqHtml(t)}</div>`
      : `<div class="fa-test bad" role="alert">${esc(t.error || T('送不出去', 'Failed'))}${t.ms !== undefined ? ` · ${esc((t.ms / 1000).toFixed(1))} ${esc(T('秒', 's'))}` : ''}${reqHtml(t)}</div>`;
    const reqHtml = t => t.request ? `<details><summary>${esc(t.kind === 'inbound' ? T('收到的回報', 'Received callback') : T('送出的請求', 'Sent request'))}</summary><pre data-nt>${esc([t.request.method && `${t.request.method} ${t.request.url}`, Object.entries(t.request.headers || {}).map(([k, v]) => `${k}: ${v}`).join('\n'), JSON.stringify(t.request.body, null, 2)].filter(Boolean).join('\n'))}</pre></details>` : '';
    async function loadLog(key, cursor = null) {
      const previous = logs.get(key);
      logs.set(key, { items: cursor ? previous.items : [], busy: true });
      draw();
      const q = new URLSearchParams();
      if (key) q.set('connection', key);
      if (cursor) q.set('before', cursor);
      try {
        const page = await api(logApi + '?' + q);
        logs.set(key, { items: [...(cursor ? previous.items : []), ...page.items], next: page.next });
      } catch (err) { logs.set(key, { items: cursor ? previous.items : [], error: err.message }); }
      if (host.isConnected) draw();
    }
    function historyHtml(key) {
      const state = logs.get(key), status = { ok: T('成功', 'Delivered'), failed: T('失敗', 'Failed'), queued: T('稍後再試', 'Pending'), sending: T('送出中', 'Sending') };
      if (!state) return '';
      return `${state.error ? `<p role="alert" class="error">${esc(state.error)}</p>` : ''}
        ${!state.items.length && !state.busy && !state.error ? `<p class="muted small">${esc(T('還沒有送出紀錄。', 'No delivery records yet.'))}</p>` : ''}
        <ul class="fa-history">${state.items.map(item => {
          const label = `<span class="fa-st ${item.state === 'failed' ? 'fail' : item.state === 'ok' ? 'ok' : ''}"><span>${esc(status[item.state] || item.state)}</span></span>
            <span>${esc([item.card, item.event && (eventNames[item.event] || item.event), !key && item.name].filter(Boolean).join(' · '))}</span><time datetime="${esc(item.at)}">${esc(fmtTime(item.at))}</time>`;
          const info = detailId === item.id && details.get(item.id);
          return `<li>${can() ? `<button type="button" class="fa-logrow" data-fa-detail="${esc(item.id)}" aria-expanded="${detailId === item.id}">${label}</button>` : `<div class="fa-logrow">${label}</div>`}
            ${info ? `<div class="fa-logdetail">${info.error ? `<p class="error" data-nt>${esc(info.error)}</p>` : ''}
              ${info.status ? `<p class="muted small">HTTP ${esc(info.status)} · ${esc(info.ms)} ms${info.tries > 1 ? ' · ' + esc(T(`共試 ${info.tries} 次`, `${info.tries} attempts`)) : ''}</p>` : ''}${reqHtml(info)}
              ${info.response ? `<details><summary>${esc(T('對方的回應', 'Response'))}</summary><pre data-nt>${esc(info.response)}</pre></details>` : ''}
              ${info.canReplay ? `<button class="btn small" type="button" data-fa-replay="${esc(item.id)}">${esc(T('再送一次', 'Send again'))}</button>` : ''}</div>` : ''}</li>`;
        }).join('')}</ul>
        ${state.busy ? `<p class="muted small" role="status">${esc(T('讀取中…', 'Loading…'))}</p>` : ''}
        ${state.next ? `<button type="button" class="btn small" data-fa-logmore>${esc(T('更早的紀錄', 'Older records'))}</button>` : ''}`;
    }
    function drawerHtml(c) {
      const st = statusHtml(c), tabs = can() ? [['log', T('送出紀錄', 'Sent')], ['set', T('設定', 'Settings')]] : [['log', T('送出紀錄', 'Sent')]];
      if (!can()) dtab = 'log';
      const a = c.auth || { type: 'none' }, row = (label, val, step) => `<div class="fa-set"><div><span class="muted small">${esc(label)}</span><div data-nt>${val}</div></div><button type="button" class="btn small" data-fa-edit="${step}">${esc(T('改', 'Edit'))}</button></div>`;
      const u = uses(c);
      return `<aside class="fa-drawer" aria-label="${esc(c.name)}" data-fa-drawer="${esc(c.id)}"><div class="dh"><span class="fa-ic">${c.kind === 'act' ? I.send : I.link}</span><b class="fa-dname" data-nt>${esc(c.name)}</b><span class="fa-st ${st.cls}"><span>${esc(st.main)}</span></span><button type="button" class="ic" data-fa="close" aria-label="${esc(T('關閉', 'Close'))}">${I.x}</button></div>
        <div class="fa-dtabs" role="tablist">${tabs.map(([k, n]) => `<button type="button" role="tab" aria-selected="${dtab === k}" data-fa-dtab="${k}">${esc(n)}</button>`).join('')}</div>
        <div class="db">${dtab === 'log' ? `${can() ? `<button type="button" class="btn small" data-fa="test">${esc(T('送一則測試', 'Send a test'))}</button>${testBox(tests[c.id])}` : ''}
            <div class="fa-last"><span class="muted small">${esc(T('最近一次', 'Last result'))}</span><div>${esc(st.main)}${st.sub ? ` · <span data-nt>${esc(st.sub)}</span>` : ''}</div></div>
            ${c.kind === 'act' ? `<p class="muted small">${esc(T('請它做事的要重跑，到卡片上那一步按「再跑一次」。', 'To run it again, press "Run again" on that step of the card.'))}</p>` : ''}
            ${historyHtml(c.id)}`
        : `${row(T('連到哪裡', 'Where'), `${esc(c.method || 'POST')} ${esc(shownUrl(c))} · ${esc(AUTH[a.type])}${a.user ? ' ' + esc(a.user) : ''}${a.header ? ' ' + esc(a.header) : ''}${a.hasSecret ? ' ••••' + esc(a.last4 || '') : ''}${(c.headers || []).length ? ' · ' + esc(T(`其他標頭 ${c.headers.length} 個`, `${c.headers.length} more headers`)) : ''}<div class="muted small" data-fa-url-kept>${esc(KEPT)}</div>`, 2)}
            ${row(c.kind === 'act' ? T('哪一步用它', 'Used by') : T('什麼時候送', 'Sends when'), u.length ? u.map(x => esc(x.full)).join('<br>') : esc(T('還沒選', 'Nothing yet')) + (c.kind === 'act' ? '' : `<div class="muted small" data-fa-nowhen>${esc(T('現在不會送。按「改」在這裡勾，或到流程步驟加「通知」。', 'Nothing is sent yet. Press Edit to pick events here, or add a notification to a workflow step.'))}${kit.flowPath ? ` <a href="${esc(kit.flowPath)}" data-settings-section="workflow">${esc(T('去流程設定', 'Workflow settings'))} ›</a>` : ''}</div>`), 3)}
            ${row(T('送什麼內容', 'Content'), !c.body ? esc(T('卡號、步驟、狀態（舊格式）', 'Card, step, status (old format)')) : c.body.mode !== 'fields' ? `<code>${esc(c.body.text)}</code>` : esc(c.body.fields.map(f => FIELD[f]).join('、')), 4)}
            <div class="fa-set"><div><span class="muted small">${esc(T('送不出去時', 'If it fails'))}</span><div>${esc(T(`每次最多等 ${c.timeoutSec || 10} 秒`, `Wait up to ${c.timeoutSec || 10} seconds`))}</div></div>
              <label>${esc(T('等待秒數', 'Timeout'))} <select data-fa-policy="timeoutSec">${[5, 10].map(n => `<option value="${n}"${(c.timeoutSec || 10) === n ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
              ${c.kind === 'act' ? '' : `<label>${esc(T('再試次數', 'Retries'))} <select data-fa-policy="retry">${[0, 1, 2, 3].map(n => `<option value="${n}"${(c.retry ?? 2) === n ? ' selected' : ''}>${n}</option>`).join('')}</select></label>`}
              <label class="chk"><input type="checkbox" data-fa-policy="autoPause"${c.autoPause ? ' checked' : ''}> ${esc(T('連續失敗 3 筆時暫停', 'Pause after 3 consecutive failures'))}</label></div>
            <button type="button" class="btn small danger-outline" data-fa="del">${esc(T('刪除', 'Delete'))}</button>`}</div></aside>`;
    }
    function draw() {
      onCount(d.connections.length);
      const c = sel && d.connections.find(x => x.id === sel);
      if (!c) sel = null;
      const tabs = [['conns', T('連線', 'Connections'), d.connections.length], ['scripts', T('電腦上的腳本', 'Scripts on computers'), d.scripts.length]];
      if (can()) tabs.push(['templates', T('範本', 'Templates'), d.templates?.length || 0]);
      tabs.push(['history', T('送出紀錄', 'Delivery history'), '']);
      host.innerHTML = `<div class="fa"><div class="fa-top"><div class="fa-tabs" role="tablist">${tabs.map(([k, n, x]) => `<button type="button" role="tab" aria-selected="${tab === k}" data-fa-tab="${k}">${esc(n)} <span class="muted">${x}</span></button>`).join('')}</div>
        ${tab === 'conns' ? `<button type="button" class="btn small${can() ? ' primary' : ''}" data-fa="new"${can() ? '' : ` disabled title="${T('只有管理員能建連線', 'Only admins can add connections')}"`}>${T('＋ 新增連線', '+ Add connection')}</button>` : ''}
        ${tab === 'templates' ? `<button type="button" class="btn small primary" data-fa-tpl-action="new">${T('＋ 新增範本', '+ Add template')}</button>` : ''}
        ${can() ? `<div class="fa-menu"><button type="button" class="ic" data-fa="menu" aria-haspopup="menu" aria-label="${esc(T('更多', 'More'))}">${I.more}</button></div>` : ''}</div>
        <div class="fa-two${c && tab === 'conns' ? '' : ' solo'}"><section class="fa-mainc">${tab === 'conns' ? listHtml() : tab === 'scripts' ? scriptsHtml() : tab === 'templates' ? templateTable(d.templates || [], 'project', T) : historyHtml('')}</section>${c && tab === 'conns' ? drawerHtml(c) : ''}</div></div>`;
    }
    const reload = async next => { d = next?.connections ? next : await api(base); if (host?.isConnected) draw(); };

    // ---- 新增／修改對話框：四步 ----
    function dialog({ conn = null, preset = null, only = null, upgrade = null } = {}) {
      const p = PRESETS[preset] || null;
      const f = conn ? { name: conn.name, kind: conn.kind || 'notify', url: '', host: conn.host, method: conn.method || 'POST', auth: { type: conn.auth?.type || 'none', user: conn.auth?.user || '', header: conn.auth?.header || '', secret: '' }, headers: (conn.headers || []).map(h => ({ name: h.name, value: '' })), events: (conn.events || []).map(e => ({ ...e })), body: conn.body ? structuredClone(conn.body) : { mode: 'fields', fields: DEF_FIELDS.slice() } }
        : { name: '', kind: p?.kind || 'notify', url: '', method: 'POST', auth: { type: 'none', user: '', header: '', secret: '' }, headers: [], events: [], body: structuredClone(p?.body || { mode: 'fields', fields: DEF_FIELDS }) };
      f.subscriptions = [...(conn?.subscriptions || [])];
      f.cardTypes = [...(conn?.cardTypes || [])];
      f.json = f.body.mode === 'json' ? f.body.text : '{"card":"{{card}}","event":"{{event}}"}';
      if (f.body.mode === 'json') f.body.text = PRESETS.chat.body.text;
      let step = only || (conn ? 2 : p ? 2 : 1), kindName = p?.name || (conn ? kindText(conn) : ''), tested = null, nameTouched = !!conn, flowId = forStep?.flowId || flows[0]?.id || '', err = {}, busy = false;
      let chosen = null, values = {};
      const applyTemplate = t => {
        chosen = t; values = {}; tested = null; err = {};
        kindName = t.name; f.kind = t.kind === 'any' ? (forStep ? 'act' : f.kind) : t.kind;
        f.body = structuredClone(t.body); f.json = t.body.mode === 'json' ? t.body.text : '{"card":"{{card}}"}';
        if (f.body.mode === 'json') f.body.text = PRESETS.chat.body.text;
        f.auth = { type: t.auth === 'any' ? 'none' : t.auth, user: conn?.auth?.user || '', header: t.header || conn?.auth?.header || '', secret: '' };
        f.url = ''; if (!conn) { f.name = t.name; nameTouched = true; } step = 2;
      };
      if (upgrade) applyTemplate(upgrade);
      const locked = () => chosen || conn?.template;
      const kindLocked = () => forStep || locked()?.kind && locked().kind !== 'any';
      const authLocked = () => locked()?.auth && locked().auth !== 'any';
      const bodyLocked = () => locked() && !locked().allowBodyEdit;
      const secretSlot = k => /金鑰|密碼|token|secret|password|key/i.test(k);
      const slotValue = k => Object.hasOwn(values, k) ? values[k] : '';
      const slotUrl = () => chosen.url.replace(/\{([^{}]+)\}/g, (_, key) => slotValue(key) ? secretSlot(key) ? '••••' : slotValue(key) : `{${key}}`);
      const hasUrl = () => chosen?.url ? chosen.slots.every(k => slotValue(k).trim()) : !!f.url || !!conn && !upgrade;
      const chooseHtml = () => [['project', 'platform'], ['builtin']].map(scopes => {
        const list = (d.templates || []).filter(t => scopes.includes(t.scope) && (!forStep || t.kind !== 'notify'));
        return list.length ? `<h4>${scopes.length === 1 ? T('內建', 'Built in') : T('專案與平台範本', 'Project and platform templates')}</h4><div class="fa-presets">${list.map(t => `<button type="button" class="fa-preset" data-fa-template="${esc(t.id)}"><span class="fa-ic">${I.link}</span><b data-nt>${esc(t.name)}</b><span class="muted small">${purposeText(t.kind, T)}</span></button>`).join('')}</div>` : '';
      }).join('');
      const moved = () => !!conn && (chosen?.url ? hostOf(chosen.url) : hostOf(f.url)) && (chosen?.url ? hostOf(chosen.url) : hostOf(f.url)) !== conn.host;
      const title = () => conn ? (only ? { 2: T('連到哪裡', 'Where'), 3: f.kind === 'act' ? T('哪一步用它', 'Used by') : T('什麼時候送', 'Sends when'), 4: T('送什麼內容', 'Content') }[only] + ' · ' + conn.name : T('修改連線', 'Edit connection') + ' · ' + conn.name) : T('新增連線', 'Add connection') + (kindName ? ' · ' + kindName : '');
      const box = openModal(title(), '<div class="fa-dlg" data-fa-dlg></div>', { size: 'form', foot: '<div class="fa-dfoot" data-fa-dfoot></div>' });
      const M = box.modal || box.closest('.modal'), root = box.querySelector('[data-fa-dlg]'), foot = M.querySelector('[data-fa-dfoot]');
      const tplErr = t => { for (const m of String(t).matchAll(/\{\{\s*([^}\s]*)\s*\}\}/g)) if (!FIELDS.includes(m[1])) { const n = FIELDS.map(x => [x, dist(x, m[1])]).sort((a, b) => a[1] - b[1])[0]; return T(`沒有 {{${m[1]}}} 這個欄位`, `There is no {{${m[1]}}} field`) + (n[1] <= 2 ? T(`，是不是 {{${n[0]}}}？`, `; did you mean {{${n[0]}}}?`) : ''); } return t.trim() ? '' : T('寫一行要送的文字', 'Write the line to send'); };
      const sampleV = { id: 'run_…', type: f.kind === 'act' ? 'api' : 'notify', card: 'DEMO-1', step: T('開發', 'Develop'), event: 'done', status: T('進行中', 'In progress'), link: origin + '/#card/DEMO-1', at: new Date().toISOString(), title: T('（範例）登入頁加上忘記密碼', '(example) Forgot-password link'), owner: T('小美', 'Mei'), doer: T('小明', 'Ming'), message: T('（範例）請確認這張卡。', '(Example) Please check this card.') };
      const bytes = v => new TextEncoder().encode(v).length;
      function templateJson(values) {
        const raw = f.json.replace(/"(?:[^"\\]|\\[\s\S])*"|\{\{\s*([a-z]+)\s*\}\}/g, (token, bare) => {
          if (bare) return JSON.stringify(values[bare] ?? '');
          return JSON.stringify(JSON.parse(token).replace(/\{\{\s*([a-z]+)\s*\}\}/g, (_, name) => String(values[name] ?? '')));
        });
        const value = JSON.parse(raw);
        if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
        return value;
      }
      function bodyError() {
        if (f.body.mode === 'fields') return '';
        if (f.body.mode === 'text') return tplErr(f.body.text);
        if (bytes(f.json) > 8192) return T('JSON 範本上限 8 KB', 'The JSON template is limited to 8 KB');
        const err = tplErr(f.json);
        if (err && f.json.trim()) return err;
        try { templateJson({}); return ''; }
        catch { return T('不是合法的 JSON 物件，請檢查括號、引號與逗號', 'Enter a JSON object and check its braces, quotes and commas'); }
      }
      function preview() {
        const e = f.events[0], v = { ...sampleV, ...(e ? { step: e.step === '*' ? sampleV.step : stepName(e.step, e.flow), event: e.ev } : f.subscriptions.length ? { type: 'event', step: '', event: f.subscriptions[0] } : {}) };
        if (f.body.mode === 'text') { const t = f.body.text.replace(/\{\{\s*([a-z]+)\s*\}\}/g, (_, k) => k === 'event' ? (eventNames[v.event] || v.event) : String(v[k] ?? '')); return JSON.stringify(/(^|\.)discord(app)?\.com$/i.test((hostOf(f.url) || f.host || '').split(':')[0]) ? { content: t } : { text: t }, null, 2); }
        if (f.body.mode === 'json') { try { return JSON.stringify(templateJson(v), null, 2); } catch { return ''; } }
        return JSON.stringify({ id: v.id, type: v.type, ...Object.fromEntries(f.body.fields.map(k => [k, v[k]])) }, null, 2);
      }
      const bar = () => only ? '' : `<div class="fa-steps" aria-hidden="true">${[1, 2, 3, 4].map(i => `<span class="${i <= step ? 'on' : ''}"></span>`).join('')}</div><p class="muted small">${esc(T(`第 ${step} 步，共 4 步`, `Step ${step} of 4`))}${kindName ? ' · ' + esc(kindName) : ''}</p>`;
      const fe = k => err[k] ? `<p class="error" role="alert">${esc(err[k])}</p>` : '';
      function s2() {
        const a = f.auth, sec = (label, ph) => `<label>${esc(label)}<span class="pwd-wrap"><input data-ff="secret" type="password" autocomplete="new-password" value="${esc(a.secret)}" placeholder="${esc(ph)}"${err.secret ? ' aria-invalid="true"' : ''}><button type="button" class="pwd-eye" data-fa-eye>${esc(T('顯示', 'Show'))}</button></span></label>${fe('secret')}`;
        const keep = conn && conn.auth?.type === a.type && conn.auth?.hasSecret && !moved() ? T('不改就留空', 'Leave blank to keep') : '';
        return `${upgrade ? `<p class="fa-warn">${esc(T(`範本第 ${conn.template.revision} 版 → 第 ${upgrade.revision} 版。測試成功後才能換新版。`, `Template v${conn.template.revision} → v${upgrade.revision}. Test before switching.`))}</p><div class="fa-pv"><b>${T('原範本 → 新範本', 'Old template → New template')}</b><pre data-nt>${esc([conn.template, upgrade].map(t => [t.url, AUTH[t.auth] || t.auth, JSON.stringify(t.body)].join('\n')).join('\n→\n'))}</pre></div>` : ''}
          ${chosen && !kindLocked() ? `<label>${T('用途', 'Purpose')}<select data-ff="kind">${['notify', 'act'].map(k => `<option value="${k}"${f.kind === k ? ' selected' : ''}>${purposeText(k, T)}</option>`).join('')}</select></label>` : ''}
          <div class="field">${chosen?.url ? `${chosen.slots.map(k => `<label>${esc(k)}<input type="${secretSlot(k) ? 'password' : 'text'}" autocomplete="off" maxlength="500" data-fa-slot="${esc(k)}" value="${esc(slotValue(k))}"></label>`).join('')}<label>${T('網址（範本固定）', 'URL (set by template)')}<input data-fa-url-preview readonly value="${esc(slotUrl())}"></label>` : conn?.template?.url ? `<p class="muted small">${esc(T(`網址由範本固定：${conn.host}`, `Host is set by the template: ${conn.host}`))}</p>` : `<label>${esc(T('網址', 'URL'))}<input data-ff="url" spellcheck="false" autocomplete="off" value="${esc(f.url)}" placeholder="${esc(conn ? T(`現在連到 ${shownUrl(conn)}；不改就留空`, `Now ${shownUrl(conn)}; leave blank to keep`) : 'https://')}"${err.url ? ' aria-invalid="true"' : ''}></label>`}${conn ? `<p class="muted small" data-fa-url-kept>${esc(KEPT)}</p>` : ''}${fe('url')}
            ${isHttp(f.url) ? `<p class="fa-plain">${esc(T('http 沒有加密：內容和金鑰會被看到。存之前會再確認一次。', 'http is not encrypted: content and keys can be seen. You will confirm before saving.'))}</p>` : ''}</div>
          ${moved() ? `<p class="fa-warn" role="status">${esc(T(`主機換成 ${hostOf(f.url)}：金鑰和其他標頭要重填，舊的不會帶過去。`, `Host changed to ${hostOf(f.url)}: re-enter the key and headers; the old ones will not be sent there.`))}</p>` : ''}
          <div class="field"><span class="fa-lbl">${esc(T('驗證方式', 'Authentication'))}</span>${authLocked() ? `<span class="muted small">${AUTH[a.type]}</span>` : `<div class="fa-seg" role="radiogroup">${Object.entries(AUTH).map(([k, n]) => `<button type="button" role="radio" aria-checked="${a.type === k}" data-fa-auth="${k}">${esc(n)}</button>`).join('')}</div>`}</div>
          ${a.type === 'bearer' ? sec(T('金鑰（送 Authorization: Bearer）', 'Key (sent as Authorization: Bearer)'), keep) : ''}
          ${a.type === 'basic' ? `<label>${esc(T('帳號', 'User'))}<input data-ff="user" autocomplete="off" value="${esc(a.user)}"></label>${fe('user')}${sec(T('密碼', 'Password'), keep)}` : ''}
          ${a.type === 'header' ? `<label>${esc(T('標頭名稱', 'Header name'))}<input data-ff="header" autocomplete="off" spellcheck="false" value="${esc(a.header)}" placeholder="X-Api-Key"${locked()?.header ? ' readonly' : ''}></label>${fe('header')}${sec(T('值', 'Value'), keep)}` : ''}
          ${a.type === 'hmac' ? `${sec(T('簽章密碼（用 SHA-256 簽，放在 X-Aigile-Signature）', 'Signing secret (SHA-256, sent in X-Aigile-Signature)'), keep)}<button type="button" class="btn small" data-fa="gen">${esc(T('幫我產生一組', 'Generate one'))}</button><p class="muted small">${esc(T('產生的只顯示這一次，請複製到對方的設定。', 'It is shown only now; copy it to the other side.'))}</p>` : ''}
          <details class="fa-more"${f.method !== 'POST' || f.headers.length ? ' open' : ''}><summary>${esc(T('更多設定', 'More settings'))}</summary>
            <label>${esc(T('方法', 'Method'))}<select data-ff="method">${['POST', 'PUT', 'PATCH'].map(m => `<option${f.method === m ? ' selected' : ''}>${m}</option>`).join('')}</select></label>
            <div class="fa-lbl">${esc(T('其他標頭', 'More headers'))}</div>
            ${f.headers.map((h, i) => `<div class="fa-hrow"><input data-fh="${i}:name" value="${esc(h.name)}" placeholder="X-Team" aria-label="${esc(T('標頭名稱', 'Header name'))}"><input data-fh="${i}:value" value="${esc(h.value)}" placeholder="${esc(conn && !moved() && (conn.headers || []).some(y => y.name === h.name) ? T('不改就留空', 'Leave blank to keep') : T('值', 'Value'))}" aria-label="${esc(T('值', 'Value'))}"><button type="button" class="ic" data-fa-hdel="${i}" aria-label="${esc(T('刪掉', 'Remove'))}">${I.x}</button></div>${fe('h' + i)}`).join('')}
            <button type="button" class="btn small" data-fa="hadd"${f.headers.length >= 10 ? ' disabled' : ''}>${esc(T('加一個標頭', 'Add a header'))}</button>${f.headers.length >= 10 ? ` <span class="muted small">${esc(T('最多 10 個', 'Up to 10'))}</span>` : ''}</details>
          <div class="fa-testrow"><button type="button" class="btn small" data-fa="dtest"${hasUrl() ? '' : ' disabled'}>${esc(T('送一則測試', 'Send a test'))}</button></div>${testBox(tested)}`;
      }
      function s3() {
        if (f.kind === 'act') {
          if (forStep) return `<p>${T('建好後會選到目前的步驟。', 'The new connection will be selected for this step.')}</p><p data-nt>${esc(forStep.name)}</p>`;
          const u = conn ? uses(conn) : [];
          return `<p>${esc(T('請它做事的連線，在流程設定的步驟裡選「或交給自動」再挑這條連線；還能選「怎麼知道做完」：回成功就算，或等對方回報（N 分鐘沒回算卡住，回報的連結放到卡上）。', 'Pick this connection in a flow step under "Or run it automatically". There you also choose how it counts as done: when it accepts, or when it reports back.'))}</p>
            ${u.length ? `<ul class="fa-ul">${u.map(x => `<li data-nt>${esc(x.full)}</li>`).join('')}</ul>` : `<p class="muted small">${esc(T('還沒有步驟用它。', 'No step uses it yet.'))}</p>`}`;
        }
        const fl = flows.find(x => x.id === flowId) || flows[0], has = (step, ev) => f.events.some(e => e.step === step && e.ev === ev && (step === '*' || !e.flow || e.flow === fl?.id));
        const rows = [...(fl?.steps || []).filter(s => s.kind !== 'decision').map(s => [s.id, s.name]), ['*', T('任何一步', 'Any step')]];
        const groups = [['card', T('卡片', 'Cards')], ['message', T('訊息', 'Messages')], ['review', T('審查', 'Reviews')]];
        const opts = Object.keys(d.projectEvents || {});
        return `${fl ? `<div class="fa-3h"><p class="muted small">${esc(T('勾哪一步、發生什麼事時送。', 'Pick the steps and events to send.'))}</p>${flows.length > 1 ? `<select data-ff="flow" aria-label="${esc(T('流程', 'Flow'))}">${flows.map(x => `<option value="${esc(x.id)}"${x.id === fl.id ? ' selected' : ''} data-nt>${esc(x.name)}</option>`).join('')}</select>` : ''}</div>
          <table class="fa-evt"><thead><tr><th>${esc(T('步驟', 'Step'))}</th>${EVS.map(e => `<th>${esc(EV[e])}</th>`).join('')}</tr></thead><tbody>${rows.map(([id, n]) => `<tr${id === '*' ? ' class="any"' : ''}><td data-nt>${esc(n)}</td>${EVS.map(e => `<td><input type="checkbox" data-fev="${esc(id)}|${e}"${has(id, e) ? ' checked' : ''} aria-label="${esc(n + ' ' + EV[e])}"></td>`).join('')}</tr>`).join('')}</tbody></table>
          ` : ''}
          ${groups.map(([group, label]) => {
            const keys = opts.filter(key => key.startsWith(group + '.'));
            return `<fieldset class="fa-eventgroup"><legend>${esc(label)}</legend><div class="fa-fields">
              ${keys.map(k => `<label class="chk"><input type="checkbox" data-fsubscription="${k}"${f.subscriptions.includes(k) ? ' checked' : ''}> ${esc(eventNames[k])}</label>`).join('')}
              <label class="chk"><input type="checkbox" data-fgroup="${group}"${keys.every(k => f.subscriptions.includes(k)) ? ' checked' : ''}> ${esc(T('全選', 'Select all'))}</label></div></fieldset>`;
          }).join('')}
          <fieldset class="fa-eventgroup"><legend>${esc(T('只送這些卡類型', 'Only these card types'))}</legend><div class="fa-fields">
          ${(d.cardTypes || []).map(k => `<label class="chk"><input type="checkbox" data-fcardtype="${esc(k)}"${f.cardTypes.includes(k) ? ' checked' : ''}> ${esc(k)}</label>`).join('')}</div>
          <p class="muted small">${esc(T('人類紀錄要明確勾選才會送。', 'Human notes are sent only if selected.'))}</p></fieldset>`;
      }
      function s4() {
        const b = f.body, terr = bodyError();
        return `${bodyLocked() ? `<p class="muted small">${T('送出內容由範本指定。', 'Content comes from the template.')}</p>` : `<div class="fa-seg" role="radiogroup">${[['fields', T('勾欄位', 'Pick fields')], ...(f.kind === 'act' ? [] : [['text', T('一行文字', 'One line of text')]]), ['json', T('自己寫 JSON', 'Write JSON')]].map(([k, n]) => `<button type="button" role="radio" aria-checked="${b.mode === k}" data-fa-mode="${k}">${esc(n)}</button>`).join('')}</div>
          ${b.mode === 'fields' ? `<div class="fa-fields">${FIELDS.map(k => `<label class="chk"><input type="checkbox" data-ffield="${k}"${b.fields.includes(k) ? ' checked' : ''}> ${esc(FIELD[k])}</label>`).join('')}</div><p class="muted small">${esc(T('標題、負責人、誰做的預設不送；卡號一定要的話別拿掉。', 'Title, owner and done-by are off by default.'))}</p>`
            : `<label>${esc(b.mode === 'json' ? T('JSON 範本', 'JSON template') : T('要送的文字', 'Text to send'))}${b.mode === 'json'
              ? `<textarea data-ff="json" rows="5" spellcheck="false" aria-invalid="${!!terr}">${esc(f.json)}</textarea>`
              : `<input data-ff="text" value="${esc(b.text)}" spellcheck="false" aria-invalid="${!!terr}">`}</label>${terr ? `<p class="error" role="alert">${esc(terr)}</p>` : ''}
              ${b.mode === 'json' ? `<span class="muted small" data-fa-json-size>${bytes(f.json)} / 8192 B</span>` : ''}
              <p class="muted small">${esc(T('可以用：', 'You can use: '))}${FIELDS.map(k => `<code>{{${k}}}</code>`).join(' ')}</p>`}`}
          <div class="fa-pv"><span class="muted small">${esc(T('對方會收到（用 DEMO-1「開發 做完」當例子）', 'They will receive (example: DEMO-1 "Develop done")'))}</span><pre data-nt>${esc(preview())}</pre></div>
          ${only ? '' : `<label>${esc(T('名稱（流程裡看到的）', 'Name (shown in the flow)'))}<input data-ff="name" maxlength="40" value="${esc(f.name)}"></label>${fe('name')}`}
          ${fe('save')}`;
      }
      function render() {
        const html = step === 1 ? `<p>${T('選一個連線範本', 'Choose a connection template')}</p>${chooseHtml()}` : step === 2 ? s2() : step === 3 ? s3() : s4();
        root.innerHTML = bar() + html;
        const terr = step === 4 ? bodyError() : '';
        const next = step === 2 ? (tested ? T('下一步', 'Next') : T('先不測，下一步', 'Skip the test, next')) : T('下一步', 'Next');
        const noSave = busy || terr || upgrade && !tested?.templateTest;
        foot.innerHTML = only ? `<button class="btn" type="button" data-close>${esc(T('取消', 'Cancel'))}</button><button class="btn primary" type="button" data-fa-go="save"${noSave ? ' disabled' : ''}>${esc(upgrade ? T('換新版', 'Upgrade') : T('儲存', 'Save'))}</button>`
          : `${step > (conn || p ? 2 : 1) ? `<button class="btn" type="button" data-fa-go="back">${esc(T('上一步', 'Back'))}</button>` : `<button class="btn" type="button" data-close>${esc(T('取消', 'Cancel'))}</button>`}
            ${step === 1 ? '' : step < 4 ? `<button class="btn primary" type="button" data-fa-go="next"${step === 2 && !hasUrl() ? ' disabled' : ''}>${esc(next)}</button>` : `<button class="btn primary" type="button" data-fa-go="save"${noSave ? ' disabled' : ''}>${esc(conn ? T('儲存', 'Save') : T('完成並打開', 'Finish and turn on'))}</button>`}`;
        const h = M.querySelector('#modal-title'); if (h) h.textContent = title();
      }
      const bodyOf = () => {
        const a = f.auth, out = { method: f.method, kind: f.kind };
        if (f.url) out.url = f.url.trim();
        if (chosen) Object.assign(out, { templateId: chosen.id, templateRevision: chosen.revision, templateValues: values, ...(tested?.templateTest ? { templateTest: tested.templateTest } : {}) });
        if (a.type === 'none') out.auth = { type: 'none' };
        else if (a.secret || a.type !== conn?.auth?.type || moved() || a.user !== (conn?.auth?.user || '') || a.header !== (conn?.auth?.header || '')) out.auth = { type: a.type, ...(a.type === 'basic' ? { user: a.user.trim() } : {}), ...(a.type === 'header' ? { header: a.header.trim() } : {}), ...(a.secret ? { secret: a.secret.trim() } : {}) };
        out.headers = f.headers.filter(h => h.name.trim()).map(h => ({ name: h.name.trim(), ...(h.value ? { value: h.value } : {}) }));
        if (f.kind !== 'act') Object.assign(out, { events: f.events, subscriptions: f.subscriptions, cardTypes: f.cardTypes });
        out.body = f.body.mode === 'fields' ? { mode: 'fields', fields: f.body.fields } : { mode: f.body.mode, text: (f.body.mode === 'json' ? f.json : f.body.text).trim() };
        return out;
      };
      // 欄位底下的紅字：網址先在這裡擋一次，其他照伺服器的話
      function check2() {
        err = {};
        const u = f.url.trim();
        if (chosen && !hasUrl()) err.url = T('請補齊範本要求的網址欄位。', 'Fill all URL fields required by the template.');
        if (chosen && u && !/^https:\/\//i.test(u)) err.url = T('範本連線的網址要從 https:// 開始。', 'Template connection URLs must start with https://.');
        if (u && !/^https?:\/\//i.test(u)) err.url = T('網址要從 https:// 開始。', 'The URL must start with https://.');
        const bad = [f.auth.type === 'header' ? f.auth.header : null, ...f.headers.map(h => h.name)].map((n, i) => [n, i - 1]).find(([n]) => n && (BAD_HEADERS.includes(n.trim().toLowerCase()) || /^(cf-|x-forwarded-|x-aigile-)/i.test(n.trim())));
        if (bad) err[bad[1] < 0 ? 'header' : 'h' + bad[1]] = T(`「${bad[0].trim()}」不能自己加，這個由平台處理。`, `"${bad[0].trim()}" is managed by the platform.`);
        return !Object.keys(err).length;
      }
      const serverErr = e => {
        const m = e.message || '';
        if (URL_CODES.has(e.code)) err.url = e.code === 'HOSTED_PRIVATE' ? T('這是內網網址，平台連不到。要接公司內網的系統，請用「電腦上的腳本」。', 'This is an internal address the platform cannot reach. Use a script on a computer in that network.') : e.code === 'BAD_URL' ? T('網址要從 https:// 開始。', 'The URL must start with https://.') : m;
        else if (/金鑰|密碼/.test(m)) err.secret = m; else if (/帳號/.test(m)) err.user = m; else if (/標頭/.test(m)) { const i = f.headers.findIndex(h => h.name && m.includes(h.name)); err[i >= 0 ? 'h' + i : f.auth.type === 'header' ? 'header' : 'save'] = m; } else if (/名稱/.test(m)) err.name = m; else err.save = m;
      };
      async function save() {
        if (!check2()) { step = only ? step : 2; return render(); }
        const body = bodyOf();
        if (!only || only === 4) body.name = (f.name || hostOf(f.url) || conn?.host || '').trim().slice(0, 40);
        if (isHttp(f.url) && !await confirmDialog({ title: T('用 http 連線？', 'Use http?'), message: esc(T('這條沒有加密，金鑰會被看到。能用 https 就用 https。', 'This is not encrypted; keys can be seen. Use https when you can.')), confirmText: T('還是用 http', 'Use http anyway') })) return;
        if (isHttp(f.url)) body.allowHttp = true;
        if (!conn) body.turnOn = true;
        busy = true; render();
        try {
          const next = await api(base + '/connections' + (conn ? '/' + encodeURIComponent(conn.id) : ''), { method: conn ? 'PUT' : 'POST', body });
          closeModal();
          if (!conn) { sel = next.created; dtab = 'log'; }
          await reload(next);
          if (sel && dtab === 'log' && host) void loadLog(sel);
          if (next.created) onCreated?.(next.created, next);
          toast(conn ? T('已儲存', 'Saved') : T('已打開，流程走到勾的地方就會送', 'Turned on; it sends when the flow gets there'));
        } catch (e) { busy = false; err = {}; serverErr(e); if (!only && (err.url || err.secret || err.user || err.header || Object.keys(err).some(k => /^h\d/.test(k)))) step = 2; render(); }
      }
      box.addEventListener('input', e => {
        const t = e.target, k = t.dataset.ff, h = t.dataset.fh;
        if (upgrade && tested) { tested = null; foot.querySelector('[data-fa-go=save]').disabled = true; }
        if (t.dataset.faSlot !== undefined) {
          values = { ...values, [t.dataset.faSlot]: t.value };
          root.querySelector('[data-fa-url-preview]').value = slotUrl();
          const next = foot.querySelector('[data-fa-go=next]');
          if (next) next.disabled = !hasUrl();
          root.querySelector('[data-fa=dtest]').disabled = !hasUrl();
          return;
        }
        if (k === 'url') { f.url = t.value; delete err.url; if (!nameTouched) f.name = hostOf(t.value); if (moved()) { f.auth.secret = ''; f.headers.forEach(x => { x.value = ''; }); } const b = foot.querySelector('[data-fa-go="next"]'); if (b) b.disabled = !hasUrl(); root.querySelector('[data-fa=dtest]').disabled = !hasUrl(); const pl = root.querySelector('.fa-plain'), w = root.querySelector('.fa-warn'); if (!!pl !== isHttp(f.url) || !!w !== moved()) render(); }
        else if (k === 'secret') f.auth.secret = t.value; else if (k === 'user') f.auth.user = t.value; else if (k === 'header') f.auth.header = t.value;
        else if (k === 'name') { f.name = t.value; nameTouched = true; }
        else if (k === 'text' || k === 'json') {
          if (k === 'json') f.json = t.value; else f.body.text = t.value;
          const pv = root.querySelector('.fa-pv pre'), size = root.querySelector('[data-fa-json-size]');
          if (pv) pv.textContent = preview();
          if (size) size.textContent = bytes(f.json) + ' / 8192 B';
          const er = bodyError(), ex = t.closest('label').nextElementSibling;
          if (er) { if (ex?.classList.contains('error')) ex.textContent = er; else t.closest('label').insertAdjacentHTML('afterend', `<p class="error" role="alert">${esc(er)}</p>`); } else if (ex?.classList.contains('error')) ex.remove();
          t.setAttribute('aria-invalid', String(!!er)); const sb = foot.querySelector('[data-fa-go="save"]'); if (sb) sb.disabled = busy || !!er;
        }
        else if (h) { const [i, part] = h.split(':'); f.headers[+i][part] = t.value; }
      });
      box.addEventListener('change', e => {
        const t = e.target;
        if (t.dataset.ff === 'kind') { f.kind = t.value; render(); }
        else if (t.dataset.ff === 'method') f.method = t.value;
        else if (t.dataset.ff === 'flow') { flowId = t.value; render(); }
        else if (t.dataset.fsubscription) {
          f.subscriptions = f.subscriptions.filter(key => key !== t.dataset.fsubscription);
          if (t.checked) f.subscriptions.push(t.dataset.fsubscription);
          render();
        } else if (t.dataset.fgroup) {
          const keys = Object.keys(d.projectEvents || {}).filter(key => key.startsWith(t.dataset.fgroup + '.'));
          f.subscriptions = [...f.subscriptions.filter(key => !keys.includes(key)), ...(t.checked ? keys : [])];
          render();
        } else if (t.dataset.fcardtype) {
          f.cardTypes = f.cardTypes.filter(key => key !== t.dataset.fcardtype);
          if (t.checked) f.cardTypes.push(t.dataset.fcardtype);
        }
        else if (t.dataset.fev) { const [step2, ev] = t.dataset.fev.split('|'), fl = step2 === '*' ? null : flowId || flows[0]?.id, same = e2 => e2.step === step2 && e2.ev === ev && (step2 === '*' || !e2.flow || e2.flow === fl); f.events = f.events.filter(x => !same(x)); if (t.checked) f.events.push({ ...(fl ? { flow: fl } : {}), step: step2, ev }); }
        else if (t.dataset.ffield) { const k = t.dataset.ffield; f.body.fields = FIELDS.filter(x => x === k ? t.checked : f.body.fields.includes(x)); const pv = root.querySelector('.fa-pv pre'); if (pv) pv.textContent = preview(); }
      });
      M.addEventListener('click', async e => {
        const b = e.target.closest('button'); if (!b || b.hasAttribute('data-close')) return;
        if (b.dataset.faTemplate) { applyTemplate(d.templates.find(t => t.id === b.dataset.faTemplate)); return render(); }
        if (b.dataset.faPreset) { const q = PRESETS[b.dataset.faPreset]; f.kind = q.kind; f.body = structuredClone(q.body); kindName = q.name; step = 2; return render(); }
        if (b.dataset.faAuth) { f.auth = { ...f.auth, type: b.dataset.faAuth, secret: '' }; delete err.secret; return render(); }
        if (b.dataset.faMode) { f.body = { fields: DEF_FIELDS.slice(), text: PRESETS.chat.body.text, ...f.body, mode: b.dataset.faMode }; return render(); } // 兩邊各自留著，切回來不會不見
        if (b.dataset.faHdel !== undefined) { f.headers.splice(+b.dataset.faHdel, 1); err = {}; return render(); }
        if (b.hasAttribute('data-fa-eye')) { const i = b.parentElement.querySelector('input'); i.type = i.type === 'password' ? 'text' : 'password'; b.textContent = i.type === 'password' ? T('顯示', 'Show') : T('隱藏', 'Hide'); return; }
        const a = b.dataset.fa, go = b.dataset.faGo;
        if (a === 'hadd' && f.headers.length < 10) { f.headers.push({ name: '', value: '' }); return render(); }
        if (a === 'gen') { const r = new Uint8Array(24); crypto.getRandomValues(r); f.auth.secret = [...r].map(x => x.toString(16).padStart(2, '0')).join(''); render(); const i = root.querySelector('[data-ff="secret"]'); if (i) { i.type = 'text'; i.select(); } if (await copyText(f.auth.secret)) toast(T('已產生並複製，只顯示這一次', 'Generated and copied; shown only now')); return; }
        if (a === 'dtest') {
          if (!check2()) return render();
          b.disabled = true; b.textContent = T('測試中…', 'Testing…');
          tested = await api(base + '/test', { method: 'POST', body: { ...bodyOf(), ...(conn ? { connId: conn.id } : {}) } }).catch(x => { serverErr(x); return { ok: false, error: x.message }; });
          return render();
        }
        if (go === 'back') { step = step - 1; if (step === 1) { chosen = null; kindName = ''; } return render(); }
        if (go === 'next') { if (step === 2 && !check2()) return render(); step = step + 1; return render(); }
        if (go === 'save') return save();
      });
      render();
    }

    async function del(c) {
      const u = uses(c).filter(x => /自動步驟|automatic/.test(x.full));
      if (!await confirmDialog({ title: T(`刪除「${c.name}」？`, `Delete "${c.name}"?`), message: `<ul class="fa-ul">${u.length ? `<li>${esc(T('這幾步會改找人處理：', 'These steps will ask a person instead: ') + u.map(x => x.full).join('、'))}</li>` : ''}<li>${esc(T('用到它的通知不會再送。紀錄仍保留 30 天。', 'Its notifications stop. Delivery records stay for 30 days.'))}</li><li>${esc(T('不能復原。', 'This cannot be undone.'))}</li></ul>`, confirmText: T('刪除', 'Delete'), danger: true })) return;
      sel = null;
      await reload(await api(`${base}/connections/${encodeURIComponent(c.id)}`, { method: 'DELETE' }));
      toast(T('已刪除', 'Deleted'));
    }
    function menu(btn) {
      document.querySelector('.fa-pop')?.remove();
      const pop = document.createElement('div');
      pop.className = 'fa-pop'; pop.setAttribute('role', 'menu');
      pop.innerHTML = `<button type="button" role="menuitem" data-fa-m="${d.on ? 'pause' : 'resume'}">${esc(d.on ? T('全部暫停', 'Pause all') : T('全部恢復', 'Resume all'))}</button>
        <label class="chk"><input type="checkbox" data-fa-m="title"${d.sendTitle ? ' checked' : ''}> ${esc(T('沒設內容的舊連線也帶標題', 'Old connections without content settings include the title'))}</label>`;
      btn.parentElement.append(pop);
      const off = e => { if (!pop.contains(e.target) && e.target !== btn) { pop.remove(); document.removeEventListener('click', off, true); } };
      setTimeout(() => document.addEventListener('click', off, true));
      pop.addEventListener('click', async e => { const m = e.target.closest('button[data-fa-m]')?.dataset.faM; if (!m) return; pop.remove(); await setOn(m === 'resume'); });
      pop.addEventListener('change', async e => { if (e.target.dataset.faM === 'title') { pop.remove(); await reload(await api(base, { method: 'PUT', body: { sendTitle: e.target.checked } })); toast(T('已儲存', 'Saved')); } });
    }
    async function setOn(on) {
      if (!on && !await confirmDialog({ title: T('全部暫停？', 'Pause all?'), message: esc(T('暫停後通知不會送；自動步驟會直接改找人處理。', 'Nothing is sent while paused; automatic steps go straight to a person.')), confirmText: T('全部暫停', 'Pause all') })) return;
      await reload(await api(base, { method: 'PUT', body: { on } }));
      toast(on ? T('已恢復', 'Resumed') : T('已全部暫停', 'All paused'));
    }

    if (forStep) {
      if (can()) dialog();
      return;
    }
    host.onclick = async e => {
      try {
        const t = e.target;
        const tplAction = t.closest('[data-fa-tpl-action]');
        if (tplAction) return await templateAction(tplAction, d.templates || [], base + '/templates', kit, reload);
        const upgrade = t.closest('[data-fa-upgrade]');
        if (upgrade) {
          const c = d.connections.find(x => x.id === upgrade.dataset.faUpgrade);
          const latest = d.templates?.find(t => t.id === c.template.id);
          if (latest) return dialog({ conn: c, only: 2, upgrade: latest });
        }
        const pre = t.closest('[data-fa-preset]'); if (pre && host.contains(pre)) return dialog({ preset: pre.dataset.faPreset });
        const onSw = t.closest('[data-fa-on]');
        if (onSw) { e.stopPropagation(); const c = d.connections.find(x => x.id === onSw.dataset.faOn), on = !c.enabled; onSw.disabled = true; await reload(await api(`${base}/connections/${encodeURIComponent(c.id)}`, { method: 'PUT', body: { enabled: on } })); return toast(on ? T('已打開', 'Turned on') : T('已暫停', 'Paused')); }
        const tb = t.closest('[data-fa-tab]'); if (tb) { tab = tb.dataset.faTab; detailId = null; return tab === 'history' ? loadLog('') : draw(); }
        const dt = t.closest('[data-fa-dtab]'); if (dt) { dtab = dt.dataset.faDtab; return dtab === 'log' && sel ? loadLog(sel) : draw(); }
        const ed = t.closest('[data-fa-edit]'); if (ed) return dialog({ conn: d.connections.find(x => x.id === sel), only: +ed.dataset.faEdit });
        const detail = t.closest('[data-fa-detail]'), replay = t.closest('[data-fa-replay]'), logKey = tab === 'history' ? '' : sel;
        if (t.closest('[data-fa-logmore]')) return loadLog(logKey, logs.get(logKey)?.next);
        if (detail) {
          const id = detail.dataset.faDetail;
          if (detailId === id) { detailId = null; return draw(); }
          detailId = id;
          detail.disabled = true;
          details.set(id, await api(logApi + '/' + encodeURIComponent(id)));
          return draw();
        }
        if (replay) {
          if (!await confirmDialog({ title: T('再送一次？', 'Send again?'), message: esc(T('對方會收到同一筆通知內容。', 'The recipient will get the same notification content.')), confirmText: T('再送一次', 'Send again') })) return;
          replay.disabled = true;
          await api(logApi + '/' + encodeURIComponent(replay.dataset.faReplay) + '/replay', { method: 'POST', body: {} });
          toast(T('已排入重送', 'Queued to send again'));
          return loadLog(logKey);
        }
        const a = t.closest('[data-fa]')?.dataset.fa, c = sel && d.connections.find(x => x.id === sel);
        if (a === 'copy') return (await copyText(cmd)) && toast(T('已複製', 'Copied'));
        if (a === 'new') return dialog();
        if (a === 'scripts') { tab = 'scripts'; return draw(); }
        if (a === 'resume') return setOn(true);
        if (a === 'menu') return menu(t.closest('[data-fa]'));
        if (a === 'close') { sel = null; return draw(); }
        if (a === 'del' && c) return del(c);
        if (a === 'test' && c) {
          const b = t.closest('[data-fa]'); b.disabled = true; b.textContent = T('測試中…', 'Testing…');
          tests[c.id] = await api(`${base}/connections/${encodeURIComponent(c.id)}/test`, { method: 'POST', body: {} }).catch(x => ({ ok: false, error: x.message }));
          return loadLog(c.id);
        }
        const row = t.closest('[data-fa-conn]');
        if (row && !t.closest('select, a, input')) { sel = sel === row.dataset.faConn ? null : row.dataset.faConn; detailId = null; dtab = 'log'; return sel ? loadLog(sel) : draw(); }
      } catch (err) { toast(err.message); if (host.isConnected) draw(); }
    };
    host.onkeydown = e => { const row = e.target.closest?.('[data-fa-conn]'); if (row && (e.key === 'Enter' || e.key === ' ') && e.target === row) { e.preventDefault(); row.click(); } };
    host.onchange = async e => {
      const policy = e.target.closest('[data-fa-policy]');
      if (policy && sel) {
        const field = policy.dataset.faPolicy;
        policy.disabled = true;
        try {
          await reload(await api(`${base}/connections/${encodeURIComponent(sel)}`, { method: 'PUT', body: { [field]: field === 'autoPause' ? policy.checked : Number(policy.value) } }));
          toast(T('已儲存', 'Saved'));
        } catch (err) { toast(err.message); draw(); }
        return;
      }
      const s = e.target.closest('[data-fa-fail]'); if (!s) return;
      const i = s.value.indexOf(':'), to = !s.value ? null : i < 0 ? { kind: s.value } : { kind: s.value.slice(0, i), id: s.value.slice(i + 1) };
      s.disabled = true;
      try { await reload(await api(base, { method: 'PUT', body: { failTo: to } })); toast(T('已儲存', 'Saved')); }
      catch (err) { toast(err.message); if (host.isConnected) draw(); }
    };
    draw();
  }
  window.AigileFlowExt = { open, openPlatformTemplates };
})();
