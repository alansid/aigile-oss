// 流程設定的畫面：決策點、自動步驟、通知；地圖、清單、試跑三個分頁；點哪句改哪句（右邊抽屜）；拖到旁邊＝同時做
// 只管畫面：解析用 flow-text.js、執行規則用 flow-rules.js（都跟伺服器同一份）；試跑在 flow-run.js；不打 API，改了就回 opts.onChange()
// 存的還是打的字（text.lines）和 dependsOn：規則沒動過的那行照原樣留著，動過的才照固定寫法重寫
// flow = { notice?, steps: [{ raw（伺服器的步驟原樣）, id, name, guard, extra, who, when, rules: [{ id, k, … }], back }] }
(() => {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const F = () => globalThis.AigileFlowText, R = () => globalThis.AigileFlowRules, Tree = () => globalThis.AigileFlowTree;
  const uid = () => 'l' + Math.random().toString(36).slice(2, 9);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const keyOf = w => w.kind + ':' + (w.id || ''), refOf = k => { const i = k.indexOf(':'), id = k.slice(i + 1); return { kind: k.slice(0, i), ...(id ? { id } : {}) }; };
  const svg = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const I = { lock: svg('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'), check: svg('<rect x="4" y="4" width="16" height="16" rx="3"/><path d="m8 12 3 3 5-6"/>'), user: svg('<circle cx="12" cy="8" r="4"/><path d="M4 20c1.500-4 14.500-4 16 0"/>'), bell: svg('<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>'), x: svg('<path d="M6 6l12 12M18 6 6 18"/>'), trash: svg('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>'), left: svg('<path d="M19 12H5m6-6-6 6 6 6"/>'), right: svg('<path d="M5 12h14m-6-6 6 6-6 6"/>'), inb: svg('<path d="M4 13v6h16v-6M12 4v10m-4-4 4 4 4-4"/>'), out: svg('<path d="M4 13v6h16v-6M12 15V4m-4 4 4-4 4 4"/>'), see: svg('<circle cx="11" cy="11" r="6"/><path d="m20 20-4.500-4.500"/>'), ask: svg('<path d="M5 5h14v10H11l-4 4v-4H5z"/>'), warn: svg('<path d="M12 4 3 19h18zM12 10v4m0 2.500v.01"/>'), fork: svg('<path d="M4 12h6m0 0c4 0 3-6 9-6m-9 6c4 0 3 6 9 6"/>'), send: svg('<path d="M20 4 4 11l6 3 3 6z"/>'), bolt: svg('<path d="M13 3 5 14h6l-1 7 8-11h-6z"/>'), info: svg('<circle cx="12" cy="12" r="8"/><path d="M12 11v5m0-8v.01"/>') };
  const ORD = ['bad', 'need', 'act', 'gate', 'give', 'review', 'check', 'ok', 'late'];
  const SYS = ['commit', 'pushBranch', 'pushMain', 'migrate', 'deploy'];

  // ---------- 打的字 ↔ 規則 ----------
  const stepNames = steps => steps.map(s => ({ id: s.id, name: s.name || '（沒名字）' }));
  const ctxOf = (opts, steps, s) => ({ people: opts.people || [], roles: opts.roles || [], skills: opts.skills, steps: stepNames(steps), stepId: s.id, action: s.raw?.action });
  const bare = ({ _o, _src, ...x }) => x;
  const seal = (x, src) => { x._src = src; x._o = JSON.stringify(bare(x)); return x; };
  function readLines(s, lines, opts, steps) {
    const c = ctxOf(opts, steps, s), p = F().parse(lines, c), by = new Map(lines.map(l => [l.id, l])), kinds = new Map(p.spans.map(x => [x.lineId, x]));
    const skillLines = lines.filter(l => kinds.get(l.id)?.kind === 'skills');
    Object.assign(s, { who: p.assignees, when: p.when, rules: [], back: null,
      skills: p.skills.map(({ name, version }) => ({ name, version })), skillLines });
    const whoLines = [], whenLines = [];
    for (const l of lines) {
      if (!String(l.text || '').trim()) continue;
      const bad = p.problems.find(x => x.lineId === l.id), kind = kinds.get(l.id)?.kind;
      if (kind === 'skills') continue;
      if (bad && bad.code !== 'backNoApprove') { s.rules.push({ id: l.id, k: 'bad', line: l }); continue; }
      if (kind === 'who') { whoLines.push(l); continue; }
      if (kind === 'when') { whenLines.push(l); continue; }
      if (kind === 'need') s.rules.push(seal({ id: l.id, k: 'need', items: p.need.filter(x => x.lineId === l.id).map(x => x.label) }, l));
      else if (kind === 'gate') { const g = p.gates.find(x => x.lineId === l.id); s.rules.push({ id: l.id, k: 'gate', step: g.step, fact: g.fact }); } // 不封存，每次照現在的步驟名稱重寫
      else if (kind === 'io') s.rules.push(seal({ id: l.id, k: 'give', t: l.text.trim().replace(/^要交\s*[：:]?\s*/, '').replace(/[。.]$/, '') }, l));
      else if (kind === 'approve') { const a = p.approve.find(x => x.lineId === l.id); s.rules.push(seal({ id: l.id, k: 'ok', who: a.who, mode: a.mode, ...(a.count ? { count: a.count } : {}) }, l)); }
      else if (kind === 'back') { const b = p.back; s.back = b && b.lineId === l.id ? seal({ id: l.id, to: b.to, max: b.max, escalate: b.escalate || null, _name: nameIn(steps, b.to) }, l) : s.back; if (!b || b.lineId !== l.id) s.rules.push({ id: l.id, k: 'bad', line: l }); }
      else if (kind === 'timeout') { const t = p.timeout; s.rules.push(seal({ id: l.id, k: 'late', hours: t.hours, notify: t.notify, then: t.then || null }, l)); }
      else if (kind === 'action') { const a = p.actions.find(x => x.lineId === l.id); const { lineId, ...rest } = a; s.rules.push(seal({ ...rest, k: 'act' }, l)); }
      else s.rules.push(seal({ id: l.id, k: 'check', t: l.text.trim(), judge: l.judge || null }, l));
    }
    // 誰做、什麼時候走：沒動過就留原本那幾行
    s.head = { lines: [...whoLines, ...whenLines], whoId: whoLines[0]?.id || uid(), whenId: whenLines[0]?.id || uid(), o: JSON.stringify([s.who, s.when]) };
    return s;
  }
  const nameIn = (steps, id) => id === 'prev' ? 'prev' : steps.find(x => x.id === id)?.name || '';
  function linesOf(s, steps, opts) {
    if (s.opts) return [];
    const c = ctxOf(opts, steps, s), out = [], T = F();
    if (s.head.o === JSON.stringify([s.who, s.when])) out.push(...s.head.lines);
    else { if (s.who.length && !s.raw.auto) out.push({ id: s.head.whoId, ...T.line('who', s.who, c) }); if (s.when !== 'always') out.push({ id: s.head.whenId, ...T.line('when', s.when, c) }); }
    out.push(...(s.skillLines || []));
    const gen = x => {
      switch (x.k) {
        case 'bad': return x.line;
        case 'need': return x.items.length && { id: x.id, ...T.line('need', x.items, c) };
        case 'give': return x.t.trim() && { id: x.id, ...T.line('give', x.t.trim(), c) };
        case 'check': { if (!x.t.trim()) return null; const refs = (x._src?.refs || []).filter(r => x.t.includes(r.label)); return { id: x.id, text: x.t.trim().slice(0, 200), ...(refs.length ? { refs } : {}), as: 'check', ...(x.judge ? { judge: x.judge } : {}) }; }
        case 'ok': return x.who.length && { id: x.id, ...T.line('approve', x, c) };
        case 'act': return (x.who || x.confirm)?.length && { id: x.id, ...T.line(x.type, x, c) };
        case 'late': return { id: x.id, ...T.line('timeout', x, c) };
        case 'gate': return x.step && steps.some(y => y.id === x.step) && { id: x.id, ...T.line('gate', x, c) };
      }
    };
    for (const k of ORD) for (const x of s.rules.filter(r => r.k === k && (!s.raw.auto || ['need', 'give', 'late', 'bad'].includes(k)))) { const l = x._o && x._o === JSON.stringify(bare(x)) ? x._src : gen(x); if (l) out.push(l); }
    if (s.back && !s.raw.auto) {
      const b = s.back, gone = b.to !== 'prev' && !steps.some(x => x.id === b.to), to = gone || (b.to === 'prev' && steps[0]?.id === s.id) ? (steps[0]?.id === s.id ? s.id : 'prev') : b.to;
      const now = JSON.stringify({ ...bare(b), _name: nameIn(steps, b.to) });
      out.push(!gone && b._o === now && b._src ? b._src : { id: b.id, ...T.line('back', { to, max: b.max, ...(b.escalate ? { escalate: b.escalate } : {}) }, c) });
    }
    return out;
  }
  const newStep = (raw, name = '') => ({ raw, id: raw.id, name, guard: null, extra: [], who: [], when: 'always', rules: [], back: null, head: { lines: [], whoId: uid(), whenId: uid(), o: '' } });

  // 伺服器的步驟 → 畫面：有 text 用 text；沒有就從條件轉成字
  function fromServer(list, opts = {}) {
    const names = list.map(s => ({ id: s.id, name: s.name || '' }));
    return list.map(raw => {
      const s = { raw, id: raw.id, name: raw.name || '', guard: opts.guard?.(raw) || null };
      if (raw.kind === 'decision') return Object.assign(s, { extra: [], rules: [], back: null, when: 'always', who: (raw.decision?.who || []).map(w => ({ ...w })), suggest: raw.decision?.suggest || null, aiSel: raw.decision?.ai || null, decRules: raw.decision?.rules ? JSON.parse(JSON.stringify(raw.decision.rules)) : null, mode: raw.decision?.rules ? 'rules' : raw.decision?.ai ? 'ai' : raw.decision?.suggest ? 'suggest' : 'human', opts: (raw.decision?.options || []).map(o => ({ id: o.id, t: o.label, end: !!o.end, seq: [] })), head: { lines: [], whoId: uid(), whenId: uid(), o: '' } });
      const c = { people: opts.people || [], roles: opts.roles || [], steps: names, stepId: raw.id };
      const t = Array.isArray(raw.text?.lines) ? { lines: raw.text.lines.map(l => ({ ...l, id: l.id || uid() })), rest: [] } : F().toText(raw, c, uid);
      s.extra = raw.version === 2 ? [] : opts.oldLines?.(raw) || [];
      return readLines(s, t.lines, opts, names);
    });
  }
  // 條件由伺服器用同一支解析重算，這裡只送打的字
  const OWNER = { kind: 'role', id: 'PO' }, ownerOf = list => (list || []).find(w => ['role', 'person'].includes(w?.kind)) || OWNER;
  const toServer = (steps, opts = {}) => steps.map(s => {
    if (s.opts) { const { text, auto, review, actions, assignees, ...raw } = s.raw; return { ...raw, id: s.id, name: s.name, version: 2, kind: 'decision', action: 'custom', scope: 'card', when: 'always', conditions: { before: [], pass: [] }, assignee: ownerOf(s.who), decision: { who: s.who, ...(s.suggest && s.mode === 'suggest' ? { suggest: s.suggest } : {}), ...(s.aiSel && s.mode === 'ai' ? { ai: s.aiSel } : {}), ...(s.decRules && s.mode === 'rules' ? { rules: s.decRules } : {}), options: s.opts.map(o => ({ id: o.id, label: o.t, end: !!o.end })) } }; }
    const raw = s.raw.auto ? (({ assignees, review, ...r }) => ({ ...r, assignee: ownerOf([s.raw.auto.fail]) }))(s.raw) : s.raw;
    return { ...raw, id: s.id, name: s.name, version: 2, text: { v: 1, lines: linesOf(s, steps, opts).map(l => ({ id: l.id, text: l.text.trim(), ...(l.refs?.length ? { refs: l.refs } : {}), ...(l.as ? { as: l.as } : {}), ...(l.judge ? { judge: l.judge } : {}) })) } };
  });
  const parseOf = (s, steps, opts) => F().parse(linesOf(s, steps, opts), ctxOf(opts, steps, s));
  // 編成執行規則吃的步驟（體檢、試跑）
  const compiled = (steps, opts) => ({ steps: steps.map(s => (s.opts ? toServer([s], opts)[0] : { ...s.raw, id: s.id, name: s.name || '（沒名字）', version: 2, dependsOn: s.raw.dependsOn || [], text: { lines: linesOf(s, steps, opts) }, ...F().compile(parseOf(s, steps, opts)) })) });
  function plain(flow, opts = {}) {
    return flow.steps.map((s, i) => {
      if (s.opts) return `第 ${i + 1} 步 決策點「${s.name}」：${s.opts.map(o => `${o.t}${o.end ? '（走完就結束）' : ''}`).join('、')}。`;
      const d = F().describe(parseOf(s, flow.steps, opts), ctxOf(opts, flow.steps, s));
      if (s.raw.auto) d.who = s.raw.auto.type === "api" ? "自動呼叫 API" : s.raw.auto.type === "trigger" ? "等外面觸發" : "自動跑腳本";
      return `第 ${i + 1} 步「${s.name}」${d.when ? `（${d.when}）` : ''}：${d.who || '還沒寫誰做'}。` + (d.rules.length || s.guard ? '平台會擋：' + [...d.rules, ...(s.guard ? [s.guard.text] : [])].join('；') + '。' : '') + (d.checks.length ? '檢查：' + d.checks.map(c => `${c.text}（${c.judge}）`).join('；') + '。' : '') + (d.trouble.length ? '出狀況時：' + d.trouble.join('；') + '。' : '');
    });
  }

  // ---------- 前後關係：排法在 flow-tree.js；線＝dependsOn＋via（決策點的哪個答案）----------
  const edgesOf = s => (s.raw.dependsOn || []).flatMap(d => (s.raw.via?.[d]?.length ? s.raw.via[d].map(opt => ({ id: d, opt })) : [{ id: d, opt: null }]));
  const withEdges = (raw, edges) => {
    const { via, ...rest } = raw, next = {};
    for (const e of edges) if (e.opt) (next[e.id] ||= []).push(e.opt);
    return { ...rest, dependsOn: [...new Set(edges.map(e => e.id))], ...(Object.keys(next).length ? { via: next } : {}) };
  };
  const depsIn = (steps, s) => [...new Set(edgesOf(s).map(e => e.id).filter(id => steps.some(x => x.id === id)))];
  const ancestorsOf = (steps, id) => Tree().ancestors(steps, edgesOf, id);
  const directDeps = (steps, s) => [...new Set(Tree().direct(steps, edgesOf, s).map(e => e.id))];
  const treeOf = steps => Tree().parse(steps, edgesOf);
  // 樹 → 步驟順序與線；前後關係沒變的步驟留原本寫的
  function fromTree(root) {
    const L = Tree().layout(root), k = Tree().key, all = new Set(L.steps.map(s => s.id)), optIds = new Map(L.steps.filter(s => s.opts).map(s => [s.id, new Set(s.opts.map(o => o.id))]));
    const before = new Map(L.steps.map(s => [s.id, Tree().direct(L.steps, edgesOf, s).map(k)]));
    for (const s of L.steps) {
      const want = L.edges.get(s.id), old = before.get(s.id), fine = edgesOf(s).every(e => all.has(e.id) && (!optIds.has(e.id) ? !e.opt : e.opt && optIds.get(e.id).has(e.opt)));
      if (!fine || old.length !== want.length || !want.every(e => old.includes(k(e)))) s.raw = withEdges(s.raw, want);
    }
    return L;
  }
  const newOpt = (t = '', end = false) => ({ id: 'o' + Math.random().toString(36).slice(2, 8), t, end, seq: [] });

  // ---------- 畫面 ----------
  function mount(host, opts) {
    const flow = opts.flow, edit = opts.editable !== false, peek = !edit && !!opts.peek, // peek＝只能看，點一格在旁邊看內容
      st = opts.state || {}, en = opts.lang === 'en', T = (z, e) => (en ? e : z);
    Object.assign(st, { tab: st.tab || opts.tab || (edit ? 'map' : 'list'), cur: st.cur || null, open: st.open || null });
    const fresh = st.fresh ||= new Set(); // 剛加的先不念
    let add = false, dragId = null, more = new Set();
    const steps = () => flow.steps, stepOf = id => steps().find(s => s.id === id), idx = s => steps().indexOf(s), ctx = s => ctxOf(opts, steps(), s);
    const rs = (s, k) => s.rules.filter(x => x.k === k), anc = s => { const set = ancestorsOf(steps(), s.id); return steps().filter(x => set.has(x.id)); };
    const nm = w => F().nameOf(w, { people: opts.people || [], roles: opts.roles || [] }), at = w => '@' + (en && w?.kind === 'lead' ? 'Project lead' : en && w?.kind === 'requester' ? 'Requester' : nm(w) + F().kindTag(w, { people: opts.people || [], roles: opts.roles || [] }, en));
    const WHEN = { always: T('每張卡', 'Every card'), major: T('只有大改', 'Big changes only'), minor: T('只有小改', 'Small changes only'), db: T('只有動資料庫', 'Database changes only') };
    const stName = s => s?.name || (s?.opts ? T('沒寫問題', 'No question') : T('沒名字', 'No name'));
    const nm2 = s => (s.opts ? T(`決策點「${stName(s)}」`, `decision "${stName(s)}"`) : T(`「${stName(s)}」`, `"${stName(s)}"`));
    const join = l => l.join(T('、', ', '));
    const ext = () => opts.ext || { on: false, connections: [], scripts: [] };
    const connName = id => ext().connections.find(c => c.id === id)?.name || T('（已刪掉的連線）', '(deleted connection)'), script = id => ext().scripts.find(c => c.id === id);
    const autoName = a => (a.type === 'trigger' ? T('等外面觸發', 'Outside trigger') : a.type === 'api' ? T('呼叫 API：', 'API: ') + connName(a.conn) : T('跑腳本：', 'Script: ') + (script(a.script)?.name || T('（已刪掉的腳本）', '(deleted script)')));
    const whoText = s => (s.raw.auto ? T('自動：', 'Auto: ') + (s.raw.auto.type === 'trigger' ? T('等外面觸發', 'outside trigger') : s.raw.auto.type === 'api' ? connName(s.raw.auto.conn) : script(s.raw.auto.script)?.name || T('（已刪掉的腳本）', '(deleted script)')) : s.who.length ? join(s.who.map(at)) : T('還沒選誰做', 'Nobody yet'));
    const decWho = s => s.mode === 'rules' ? T('平台選', 'Auto (rules)') : s.mode === 'ai' ? (s.aiSel ? T(`AI 選：${at(s.aiSel.who)}`, `AI picks: ${at(s.aiSel.who)}`) : T('AI 選：還沒選哪隻 AI', 'AI picks: no AI yet')) + (s.who.length ? T(`，沒辦法時 ${join(s.who.map(at))} 選`, `, else ${join(s.who.map(at))}`) : '')
      : (s.who.length ? T(`${join(s.who.map(at))} 選`, `${join(s.who.map(at))} chooses`) : T('還沒選誰來選', 'Nobody chooses yet')) + (s.suggest ? T(`，${at(s.suggest)} 先建議`, `, ${at(s.suggest)} suggests`) : '');
    const EV = { start: T('開始時', 'When it starts'), done: T('做完時', 'When done'), back: T('被退回時', 'When sent back'), stuck: T('卡住時', 'When stuck') };
    const toName = t => (!t ? '…' : t.kind === 'group' ? T('專案群組', 'Project group') : t.kind === 'conn' ? connName(t.id) : at(t)), hookText = h => T(`${EV[h.ev]}通知 ${toName(h.to)}`, `${EV[h.ev]}: notify ${toName(h.to)}`), hooks = s => s.raw.hooks || [];
    let root = null, L = null; // 樹；排不成（交叉的前置）＝ null
    // 線沒變就沿用原本那棵樹（例：某個答案改成走完就結束，後面的步驟不會自己跑進另一條）
    let sig = '';
    const sigOf = () => JSON.stringify(steps().map(s => [s.id, edgesOf(s), s.opts?.map(o => o.id + o.end)])), layout = () => { const now = sigOf(); if (!root || now !== sig || L.steps.some((s, i) => s !== steps()[i])) { root = treeOf(steps()); sig = now; } L = root ? Tree().layout(root) : null; return root; };
    const loc = s => L.loc.get(s.id), take = s => { const q = loc(s).seq; q.splice(q.indexOf(s), 1); }, flat = q => Tree().flat(q);
    const numOf = s => steps().filter(x => !x.opts).indexOf(s) + 1;
    const changed = () => { st.run = null; opts.onChange?.(); };
    const commit = () => { L = fromTree(root); flow.steps = L.steps; sig = sigOf(); changed(); };

    // ---------- 誰判、白話 ----------
    const parseNow = s => parseOf(s, steps(), opts);
    const judgeNow = (s, x) => parseNow(s).checks.find(c => c.lineId === x.id)?.judge || null;
    // 還沒寫字的檢查也要能說現在是誰判：先當有字算
    const judgeFor = (s, x) => judgeNow(s, x) || (j => j && j.judge)(F().parse(linesOf({ ...s, rules: s.rules.map(r => (r === x ? { ...x, t: x.t || '—', _o: null } : r)) }, steps(), opts), ctx(s)).checks.find(c => c.lineId === x.id)) || { mode: 'ai' };
    function judgeText(s, x) {
      const j = judgeFor(s, x), h = join((j.human || []).map(at)), a = j.ai?.length ? join(j.ai.map(at)) : '';
      return j.mode === 'self' ? T(`${join(s.who.map(at)) || '做的人'} 自己確認`, 'self-confirmed') : j.mode === 'ai' ? (a ? T(`${a} 判`, `${a} judges`) : T('別的 AI 判', 'another AI judges')) : j.mode === 'human' ? T(`${h} 看`, `${h} checks`) : T(`${a || 'AI'} 先判，${h} 看過`, `${a || 'AI'} judges, then ${h} checks`);
    }
    const okText = x => { const n = x.who.map(at), one = x.who.length === 1 && x.who[0].kind !== 'role'; return one ? T(`${n[0]} 同意`, `${n[0]} approves`) : x.mode === 'all' ? T(`${join(n)} 都同意`, `${join(n)} all approve`) : x.mode === 'count' ? T(`${join(n)} ${x.count} 位同意`, `${x.count} of ${join(n)} approve`) : T(`${n.join(' 或 ')} 任一位同意`, `any of ${join(n)} approves`); };
    const prevNames = s => { const d = directDeps(steps(), s).map(stepOf).filter(Boolean); return d.length === 1 && d[0].opts ? T(`「${stName(d[0])}」重選`, `choose again: ${stName(d[0])}`) : join(d.map(stName)); };
    const backName = (s, b) => b.to !== 'prev' && stepOf(b.to) ? (b.to === s.id ? T('這一步', 'this step') : stepOf(b.to).opts ? T(`「${stName(stepOf(b.to))}」重選`, `choose again: ${stName(stepOf(b.to))}`) : `「${stName(stepOf(b.to))}」`) : prevNames(s) ? T(/重選$/.test(prevNames(s)) ? prevNames(s) : `前一步「${prevNames(s)}」`, `the previous step (${prevNames(s)})`) : T('這一步', 'this step');
    const backText = (s, b) => T(`不同意退回${backName(s, b)}，${b.max ? `最多 ${b.max} 次，再不過找 ${at(b.escalate || { kind: 'lead' })}` : '沒有上限'}`, `If rejected, back to ${backName(s, b)}${b.max ? `, up to ${b.max} times, then ${at(b.escalate || { kind: 'lead' })}` : ', no limit'}`);
    const span = h => (h % 24 ? T(`${h} 小時`, `${h} hours`) : T(`${h / 24} 天`, `${h / 24} day${h > 24 ? 's' : ''}`));
    const lateText = x => T(`${span(x.hours)}沒動提醒 ${at(x.notify)}${x.then ? `，再 ${span(x.then.hours)}找 ${at(x.then.who)}` : ''}`, `No activity for ${span(x.hours)}: remind ${at(x.notify)}${x.then ? `, after ${span(x.then.hours)} more: ${at(x.then.who)}` : ''}`);
    const RW = { any: T('人或 AI', 'People or AI'), ai: T('只有 AI', 'AI only'), human: T('只有人', 'People only'), roles: T('指定角色', 'Chosen roles'), members: T('指定成員', 'Chosen members') }, RD = { any: T('不限', 'Any'), model: T('不同模型', 'Different model'), vendor: T('不同家', 'Different vendor') }, RS = { never: T('都要審', 'Always'), notCode: T('不是程式卡', 'Not a code card'), noUiChanges: T('沒有介面變更', 'No UI changes'), noDbChanges: T('沒有資料庫變更', 'No database changes') };
    const reviewText = r => T(`要審查：${r.need} 位${r.who === 'any' ? '' : '，' + RW[r.who]}${r.needHuman ? '，至少 1 位是人' : ''}${r.differ && r.differ !== 'any' ? '，' + RD[r.differ] : ''}`, `Review: ${r.need}${r.who === 'any' ? '' : ', ' + RW[r.who]}${r.needHuman ? ', at least 1 person' : ''}${r.differ && r.differ !== 'any' ? ', ' + RD[r.differ] : ''}`);
    const reviewNote = r => (r.skipWhen && r.skipWhen !== 'never' ? T(`${RS[r.skipWhen]}時不用審`, `Skipped when: ${RS[r.skipWhen]}`) : '');
    const q = t => (t ? `「${esc(t)}」` : '…');
    const quoteAll = l => (l.length ? l.map(q).join('') : '…');
    function sentence(s, x) {
      switch (x.k) {
        case 'bad': return `${esc(x.line.text)} <small class="fe-warn">${esc(problemOf(s, x)?.message || T('要你看一下', 'Needs a look'))}</small>`;
        case 'need': return T('要先有', 'Needs ') + quoteAll(x.items);
        case 'give': return T('交出', 'Hand in ') + quoteAll(x.t.split(/[、，,]/).map(v => v.trim()).filter(Boolean));
        case 'act': return x.type === 'ask' ? T(`先問 ${esc(join(x.who.map(at)) || '…')}`, `Ask ${esc(join(x.who.map(at)) || '…')} first`) + (x.maxRounds ? T(`，最多 ${x.maxRounds} 輪`, `, up to ${x.maxRounds} rounds`) : '') : T(`整理成需求，${esc(join(x.confirm.map(at)) || '…')} 確認後鎖版`, `Draft the request; ${esc(join(x.confirm.map(at)) || '…')} confirms and locks it`);
        case 'check': return T('檢查', 'Check ') + q(x.t) + T('，', ', ') + esc(judgeText(s, x));
        case 'ok': return (x.who.length ? esc(okText(x)) : T('…同意', '… approves')) + T('才往下走', ' before it moves on') + (x === rs(s, 'ok').at(-1) ? ` <small>${esc(s.back ? backText(s, s.back) : backText(s, { to: 'prev', max: null }))}</small>` : '');
        case 'late': return esc(lateText(x));
        case 'gate': return gateText(x);
      }
    }
    // 要先符合：等別的步驟審查通過、自動做完成功（外面觸發也是自動步驟）
    const gateWhat = (t, fact) => (fact === 'review' ? T('審查通過', 'review passed') : t?.raw?.auto?.type === 'trigger' ? T('外面觸發過關', 'outside trigger passed') : T('自動做完成功', 'automatic run succeeded'));
    const gateText = x => { const t = stepOf(x.step); return T('要先等', 'Must pass first: ') + (t ? `「${esc(stName(t))}」${gateWhat(t, x.fact)}` : '…'); };
    const gateSteps = s => steps().filter(y => y.id !== s.id && !y.opts && (hasReview(y) || y.raw?.auto));
    const problemOf = (s, x) => parseNow(s).problems.find(p => p.lineId === x.id);
    const ICON = { need: 'inb', act: 'ask', gate: 'lock', give: 'out', check: 'check', ok: 'lock', late: 'bell', bad: 'warn', review: 'see', hook: 'send' };
    // 抽屜、清單共用的順序：要先有 → 先問 → 交出 → 要審查 → 檢查 → 同意 → 平台保護 → 太久沒動
    const hasReview = s => !!s.raw.review, canReview = s => !['integrate', 'pushMain', 'migrate', 'deploy'].includes(s.raw.action) && s.raw.scope !== 'batch';
    function entries(s) {
      const out = s.rules.filter(x => x.k === 'bad').map(x => ({ id: x.id, k: 'bad', x }));
      if (s.opts) return hooks(s).map(h => ({ id: h.id, k: 'hook', h }));
      for (const k of ['need', 'act', 'give']) if (!s.raw.auto || k !== 'act') out.push(...rs(s, k).map(x => ({ id: x.id, k, x })));
      if (s.raw.auto) return [...out, ...rs(s, 'late').map(x => ({ id: x.id, k: 'late', x })), ...hooks(s).map(h => ({ id: h.id, k: 'hook', h }))];
      out.push(...rs(s, 'gate').map(x => ({ id: x.id, k: 'gate', x })));
      if (hasReview(s)) out.push({ id: 'review', k: 'review' });
      out.push(...rs(s, 'check').map(x => ({ id: x.id, k: 'check', x })), ...rs(s, 'ok').map(x => ({ id: x.id, k: 'ok', x })));
      if (s.back && !rs(s, 'ok').length) out.push({ id: 'back', k: 'back' });
      for (const t of s.extra) out.push({ id: 'extra', k: 'extra', t });
      if (s.guard) out.push({ id: 'guard', k: 'guard' });
      out.push(...rs(s, 'late').map(x => ({ id: x.id, k: 'late', x })), ...hooks(s).map(h => ({ id: h.id, k: 'hook', h })));
      return out;
    }
    const guardText = s => esc(s.guard.text.replace(/^🔒\s*/u, ''));
    const entryHtml = (s, e) => (e.k === 'review' ? esc(reviewText(s.raw.review)) + (reviewNote(s.raw.review) ? ` <small>${esc(reviewNote(s.raw.review))}</small>` : '') : e.k === 'back' ? esc(T('不符合就退回', 'If it fails, back to ') + backName(s, s.back) + (s.back.max ? T(`，最多 ${s.back.max} 次`, `, up to ${s.back.max} times`) : '')) : e.k === 'guard' ? guardText(s) + (s.guard.required === false ? '' : ` <small>${T('平台保護，先同意才動手', 'Platform protection: approved before it runs')}</small>`) : e.k === 'extra' ? esc(e.t) : e.k === 'hook' ? esc(hookText(e.h)) : sentence(s, e.x));

    // ---------- 體檢：缺的擋（err），其他只提醒 ----------
    function health(all) {
      const out = [], put = (s, rid, err, t) => { if (all || !(fresh.has(rid || s.id) || fresh.has(s.id))) out.push({ s, rid, err, t }); }, label = s => T(`「${stName(s)}」`, `"${stName(s)}" `);
      const seen = new Map();
      let rank = -1;
      for (const s of steps()) {
        if (!s.name) put(s, null, 1, T('有一步還沒取名字', 'A step has no name'));
        else { if (seen.has(s.name)) put(s, null, 0, label(s) + T('有兩步同名，退回會認成前面那一步', 'two steps share this name; going back finds the earlier one')); seen.set(s.name, s); }
        for (const h of hooks(s)) if (!h.to) put(s, h.id, 1, label(s) + T('通知還沒選通知誰', 'a notification has no target'));
        if (s.opts) {
          if (s.mode === 'rules') {
            const rs0 = s.decRules?.items || [];
            if (!rs0.length) put(s, 'rules', 1, label(s) + T('還沒加規則', 'has no rules yet'));
            rs0.forEach((r, idx) => {
              const errMsg = ruleProblem(s, r, idx);
              if (errMsg) put(s, 'rules', 1, label(s) + errMsg);
            });
            const fb = s.decRules?.fallback;
            if (fb?.kind === 'option') { if (!s.opts.some(o => o.id === fb.optionId)) put(s, 'rules', 1, label(s) + T('「都不符合時」的答案被刪掉了', 'fallback answer was deleted')); }
            else if (!s.who.length) put(s, 'who', 1, label(s) + T('還沒選「都不符合時」交給誰', 'nobody chosen for fallback'));
          } else if (s.mode === 'ai') {
            if (!s.aiSel?.who) put(s, 'who', 1, label(s) + T('還沒選哪隻 AI 直接選', 'no AI picked yet'));
            if (!s.who.length) put(s, 'who', 1, label(s) + T('還沒選 AI 沒辦法時交給誰', 'no fallback person'));
          } else if (!s.who.length) put(s, 'who', 1, label(s) + T('還沒選誰來選', 'nobody chooses yet'));
          if (s.opts.some(o => !o.t.trim())) put(s, 'opts', 1, label(s) + T('有答案還沒寫', 'an answer is empty'));
          else if (new Set(s.opts.map(o => o.t.trim())).size < s.opts.length) put(s, 'opts', 1, label(s) + T('有兩個答案寫得一樣', 'two answers are the same'));
          continue;
        }
        if (s.raw.auto && s.raw.auto.type !== 'trigger' && !(s.raw.auto.conn || s.raw.auto.script)) put(s, 'who', 1, label(s) + T('還沒選要叫哪個自動', 'pick what runs automatically'));
        if (s.raw.auto && (s.raw.auto.conn ? !ext().connections.some(c => c.id === s.raw.auto.conn) : s.raw.auto.script && !script(s.raw.auto.script))) put(s, 'who', 0, label(s) + T('用的連線或腳本已經刪掉，走到會失敗找人', 'uses something that was deleted'));
        if (s.raw.auto && !ext().on) put(s, 'who', 0, label(s) + T('是自動步驟，但這個專案的「連線與腳本」還沒打開，走到會找人', 'is automatic, but connections and scripts are off in this project'));
        const r = SYS.indexOf(s.raw.action);
        if (r >= 0) { if (r < rank) put(s, null, 1, label(s) + T('排太前面：順序要是 提交 → 推主分支 → 遷移 → 部署', 'is too late: the order is commit → push main → migrate → deploy')); rank = Math.max(rank, r); }
        if (!s.raw.auto && !s.who.length && !s.rules.some(y => y.k === 'bad')) put(s, 'who', 1, label(s) + T('還沒選誰做', 'nobody does it yet')); // 看不懂的那條可能就是誰做，先改那條
        for (const x of s.rules) {
          if (x.k === 'bad') put(s, x.id, 1, label(s) + (problemOf(s, x)?.message || T('有一條看不懂', 'has a line it cannot read')));
          if ((x.k === 'give' || x.k === 'check') && !x.t.trim()) put(s, x.id, 1, label(s) + (x.k === 'give' ? T('要交的東西還沒寫', 'what to hand in is empty') : T('檢查項目還沒寫', 'a check item is empty')));
          if (x.k === 'need' && !x.items.length) put(s, x.id, 1, label(s) + T('開始前要有什麼還沒選', 'what it needs is empty'));
          if (x.k === 'gate' && !s.raw.auto && !gateSteps(s).some(y => y.id === x.step && (x.fact === 'review' ? hasReview(y) : !!y.raw.auto))) put(s, x.id, 1, label(s) + T('要先符合還沒選步驟，或那一步已經不審查／不是自動步驟', 'a must-pass-first rule has no valid step'));
          if (s.raw.auto && !['need', 'give', 'late', 'bad'].includes(x.k)) continue;
          if (x.k === 'ok' && !x.who.length) put(s, x.id, 1, label(s) + T('還沒選誰同意', 'nobody approves yet'));
          if (x.k === 'act' && !(x.who || x.confirm).length) put(s, x.id, 1, label(s) + (x.type === 'ask' ? T('還沒選先問誰', 'nobody to ask yet') : T('還沒選誰確認', 'nobody confirms yet')));
        }
        for (const p of parseNow(s).problems) if (!s.rules.some(x => x.id === p.lineId && x.k === 'bad')) put(s, s.rules.some(x => x.id === p.lineId) ? p.lineId : s.back?.id === p.lineId ? rs(s, 'ok')[0]?.id || 'back' : 'who', 1, label(s) + p.message);
      }
      const EN = { requireNoSource: w => `needs "${w.label}" but no earlier step hands it in`, requireConditionalSource: () => 'needs something an earlier step does not always hand in', backToLater: () => 'goes back to a step that is not before it; this step is redone instead', backToConditional: () => 'goes back to a step some cards skip', unreachable: () => 'can never be reached', sameAnswers: () => 'every answer goes straight on' };
      for (const w of R().health(compiled(steps(), opts), { paths: true })) { if (w.code === 'pathsLimited') { put(steps()[0], '_paths', 0, w.message); continue; } const s = stepOf(w.stepId); if (!s) continue; const rid = s.rules.some(x => x.id === w.conditionId) ? w.conditionId : rs(s, 'ok')[0]?.id || null; put(s, w.rid || rid, 0, en ? label(s) + (EN[w.code]?.(w) || w.code) : w.message); }
      return out;
    }
    const settle = keep => { for (const k of [...fresh]) if (!keep?.has(k)) fresh.delete(k); };
    const hintHtml = h => {
      if (!h.length) return '';
      const sorted = [...h].sort((a, b) => (b.err ? 1 : 0) - (a.err ? 1 : 0));
      return `<div class="fe-hint" role="status"><b>${T('可以看一下的地方：', 'Worth a look: ')}${sorted.length}</b><ul>${sorted.map(x => `<li><button type="button" class="link" data-go="${esc(x.s.id)}" data-rid="${esc(x.rid || '')}">${x.err ? `<span class="fe-err-tag">${T('要先改', 'Fix first')}</span> ` : ''}${esc(x.t)}</button></li>`).join('')}</ul></div>`;
    };
    const noticeHtml = () => (flow.notice ? `<p class="fe-note" role="note">${esc(flow.notice)}</p>` : '');

    // ---------- 清單：白話流程 ----------
    const waitNames = s => depsIn(steps(), s).map(id => stName(stepOf(id)));
    const releaseBadge = s => flow.collection?.stepId === s.id
      ? `${flow.collection.start ? `<span class="fe-collecting-node">${T('收集中', 'Collecting')}</span>` : ''}<span class="fe-release-tag">${T('拍版', 'Release point')}</span>` : '';

    function cardHtml(s, by) {
      const i = idx(s), on = edit && st.cur === s.id, b = (rid, cls, html) => (edit ? `<button type="button" class="fe-ln ${cls}${on && st.open === rid ? ' on' : ''}" data-go="${esc(s.id)}" data-rid="${esc(rid)}">${html}</button>` : `<span class="fe-ln ${cls}">${html}</span>`);
      return `<article class="fe-card${s.opts ? ' q' : ''}${on ? ' on' : ''}" data-id="${esc(s.id)}"${edit && root ? ' draggable="true"' : ''}><h3>${s.opts ? `<span class="fe-dia">${I.fork}</span>` : `<span class="fe-no">${numOf(s)}</span>`}${b('', 'name', `<span data-nt>${esc(stName(s))}</span>`)}${releaseBadge(s)}<span class="fe-who">${b('who', 'side', `<span data-nt>${esc(s.opts ? decWho(s) : whoText(s)) + (s.opts || s.raw.auto || !s.who.length ? '' : T(' 做', ''))}</span>${s.when === 'always' || s.opts ? '' : ' · ' + WHEN[s.when]}`)}</span>${by.has(s.id) ? `<span class="fe-mark">${T('看一下', 'Look')}</span>` : ''}</h3>
        <ul>${!root && depsIn(steps(), s).length ? `<li>${b('who', 'side', esc(T('等 ', 'After ') + join(waitNames(s)) + T(' 做完才開始', '')))}</li>` : ''}${entries(s).map(e => `<li>${b(e.id, ['ok', 'guard'].includes(e.k) ? 'gate' : e.k === 'late' ? 'side' : e.k === 'bad' ? 'bad' : '', `<span data-nt>${entryHtml(s, e)}</span>`)}</li>`).join('')}</ul></article>`;
    }
    const insBtn = (q, i) => `${L.seqs.indexOf(q)}:${i}`;
    function listSeq(seq, by) {
      return seq.map((x, i) => (i ? `<div class="fe-join">${edit ? `<button type="button" class="fe-ins" data-ins="${insBtn(seq, i)}" aria-label="${T('在這裡加一步', 'Add a step here')}" title="${T('在這裡加一步', 'Add a step here')}">＋</button>` : ''}</div>` : '') + (x.par ? `<div class="fe-par"><div class="tag">${T('同時做，都過才往下', 'At the same time; all must pass')}</div><div class="lanes">${x.par.map(l => `<div>${listSeq(l, by)}</div>`).join('')}</div></div>` : cardHtml(x, by) + (x.opts ? `<div class="fe-brl">${x.opts.map(o => `<div class="fe-bro"><div class="tag"><b data-nt>${T('選「', 'Choose “')}${esc(o.t || '？')}${T('」', '”')}</b> ${o.end ? T('走完就結束', 'then the card ends') : o.seq.length ? T('走完接回後面', 'then joins back') : T('直接往下', 'goes straight on')}</div>${listSeq(o.seq, by)}${edit ? `<button type="button" class="link small" data-ins="${insBtn(o.seq, o.seq.length)}">${T('＋ 這條加一步', '＋ Add a step here')}</button>` : ''}</div>`).join('')}</div>` : ''))).join('');
    }
    function listHtml(by) {
      const body = root ? listSeq(root, by) : steps().map((s, i) => (i ? `<div class="fe-join">${edit ? `<button type="button" class="fe-ins" data-ins="x:${i}" aria-label="${T('在這裡加一步', 'Add a step here')}">＋</button>` : ''}</div>` : '') + cardHtml(s, by)).join('');
      return `<div class="fe-list">${body}${edit ? `<button type="button" class="fe-addstep" data-ins="${root ? insBtn(root, root.length) : 'x:' + steps().length}">${T('＋ 加一步', '＋ Add a step')}</button>` : ''}</div>`;
    }

    // ---------- 地圖：自動排版 ----------
    const publishedSkill = name => opts.skills?.find(x => x.name === name && x.status === 'published');
    const skillMissing = ({ name, version }) => !!opts.skills && (!publishedSkill(name) || (version !== null && !publishedSkill(name).versions.includes(version)));
    function skillBadgeOf(s) {
      const skills = s.skills || [], missing = skills.some(skillMissing);
      if (!skills.length) return '';
      const title = skills.map(ref => `${ref.name} ${ref.version ? T(`第 ${ref.version} 版`, `v${ref.version}`) : T('最新版', 'latest')}${skillMissing(ref) ? T('（已下架）', ' (unavailable)') : ''}`).join('\n');
      return `<span class="fe-skill-badge${missing ? ' missing' : ''}" title="${esc(title)}">🧩 ${T(`${skills.length} 個技能`, `${skills.length} ${skills.length === 1 ? 'skill' : 'skills'}`)}</span>`;
    }
    function skillFields(s) {
      const selected = s.skills || [];
      const versionLabel = v => T(`固定第 ${v} 版`, `Pin to v${v}`);
      const chosen = selected.map(ref => {
        const skill = publishedSkill(ref.name), missing = skillMissing(ref);
        return `<div class="fe-skill-row"><b data-nt>${esc(ref.name)}</b><select data-skill-version="${esc(ref.name)}" aria-label="${esc(T(`${ref.name} 版本`, `${ref.name} version`))}"${!skill ? ' disabled' : ''}>
          <option value="">${T('跟最新版', 'Follow latest')}</option>${[...new Set([...(skill?.versions || []), ...(ref.version === null ? [] : [ref.version])])].map(v => `<option value="${v}"${v === ref.version ? ' selected' : ''}>${versionLabel(v)}</option>`).join('')}</select>
          ${missing ? `<span class="fe-skill-warning">${T('已下架', 'Unavailable')}</span>` : ref.version && ref.version < skill?.version ? `<span class="fe-skill-update">${T('有新版', 'Update available')}</span>` : ''}
          <button type="button" class="link" data-skill-remove="${esc(ref.name)}" aria-label="${esc(T(`移除 ${ref.name}`, `Remove ${ref.name}`))}">×</button></div>`;
      }).join('');
      const list = (opts.skills || []).map(skill => {
        const search = [skill.name, skill.description, ...skill.roles].join(' ').toLowerCase();
        const pending = skill.status !== 'published';
        return `<label class="fe-skill-option" data-skill-match="${esc(search)}"><input type="checkbox" data-skill-toggle="${esc(skill.name)}"${pending ? ' disabled' : selected.some(ref => ref.name === skill.name) ? ' checked' : ''}>
          <span><b data-nt>${esc(skill.name)}</b> · ${T(`第 ${skill.version} 版`, `v${skill.version}`)}${skill.hasScripts ? T(' · 含腳本', ' · Scripts included') : ''}${pending ? T(' · 等上架', ' · Pending approval') : ''}<small class="muted" data-nt>${esc(skill.description)}${skill.roles.length ? ' · ' + esc(join(skill.roles)) : ''}</small></span></label>`;
      }).join('');
      return `<section class="fe-skills"><h4>${T('使用技能', 'Skills')}</h4>${chosen}<details${st.skillPicker === s.id ? ' open' : ''}><summary>${T('＋ 加技能', '＋ Add skills')}</summary><input type="search" data-skill-search aria-label="${T('搜尋技能', 'Search skills')}" placeholder="${T('搜尋技能', 'Search skills')}"><div class="fe-skill-options">${list || `<p class="muted">${T('這個專案還沒有技能', 'This project has no skills yet')}</p>`}</div></details></section>`;
    }
    function changeSkills(s, refs) {
      const groups = [];
      const count = s.skillLines?.length || 0, before = linesOf(s, steps(), opts).length - count;
      for (const ref of refs) {
        const tail = groups.at(-1);
        const size = ref.name.length + (ref.version ? String(ref.version).length + 1 : 0);
        if (tail && tail.size + size + 1 <= F().MAX.text) { tail.refs.push(ref); tail.size += size + 1; }
        else groups.push({ size: size + '用技能 '.length, refs: [ref] });
      }
      if (groups.length + before > F().MAX.lines || refs.length > 30) {
        opts.toast?.(T('這一步的規則已達上限', 'This step has reached its rule limit'));
        return draw();
      }
      s.skills = refs;
      s.skillLines = groups.map((group, i) => ({ id: s.skillLines?.[i]?.id || uid(), ...F().line('skills', group.refs) }));
      changed(); draw();
    }
    function nodeHtml(s, by, run, tight) {
      const r0 = run?.(s), pv0 = s._prop;
      if (s.opts) {
        const free = edit && !run && !pv0 && root, st2 = r0 ? r0.t : decWho(s);
        return `<div class="fe-node dec${tight ? ' tight' : ''}${st.cur === s.id && !run && !pv0 ? ' on' : ''}${r0 ? ' s-' + r0.c : ''}${pv0 ? ' prop-' + pv0 : ''}" data-id="${esc(s.id)}"${free ? ' draggable="true"' : ''} data-drop="${T('決策點不能同時做', 'A decision cannot run in parallel')}" role="button" tabindex="0" title="${esc([stName(s), decWho(s), r0?.t].filter(Boolean).join('\n'))}" aria-label="${esc(stName(s))}">${!run && by.has(s.id) ? `<span class="fe-wn">${T('看一下', 'Look')}</span>` : ''}<h3><span class="fe-dia">${I.fork}</span><b data-nt>${esc(stName(s))}</b>${releaseBadge(s)}</h3><p${r0 ? ' class="st"' : ''} data-nt>${esc(st2)}</p>${hooks(s).length && !r0 ? `<p>${T('通知 ', 'Notify ')}${hooks(s).length}</p>` : ''}${free ? `<button type="button" class="pl b" data-plus="opt" title="${T('多一個答案', 'Add an answer')}">${T('＋ 答案', '＋ Answer')}</button>` : ''}</div>`;
      }
      const bits = [], n = (k, z) => { const c = k === 'give' ? rs(s, 'give').flatMap(x => x.t.split(/[、，,]/)).filter(v => v.trim()).length : rs(s, k).filter(x => x.t?.trim()).length; if (c) bits.push(z + ' ' + c); };
      const skillBadge = skillBadgeOf(s);
      const need = rs(s, 'need').flatMap(x => x.items).length; if (need) bits.push(T('要先有 ', 'Needs ') + need);
      n('give', T('交', 'Give')); if (hasReview(s)) bits.push(T('審 ', 'Review ') + s.raw.review.need); n('check', T('檢查', 'Check'));
      const late = rs(s, 'late')[0]; if (late) bits.push('⏱' + span(late.hours)); if (hooks(s).length) bits.push(T('通知 ', 'Notify ') + hooks(s).length);
      const gate = rs(s, 'ok').filter(x => x.who.length).map(okText), r = run?.(s), pv = s._prop;
      if (s.guard && s.guard.required !== false) gate.push(T('平台保護', 'Protected'));
      const whoTxt = whoText(s), l1 = whoTxt + (s.when === 'always' ? '' : ' · ' + WHEN[s.when]), l2 = bits.join(' · '), l3 = join(gate), tip = [stName(s), l1, l2, l3 && T('同意：', 'Approval: ') + l3, r?.t].filter(Boolean).join('\n');
      const free = edit && !run && !pv && root;
      return `<div class="fe-node${tight ? ' tight' : ''}${st.cur === s.id && !run && !pv ? ' on' : ''}${r ? ' s-' + r.c : ''}${pv ? ' prop-' + pv : ''}" data-id="${esc(s.id)}"${free ? ' draggable="true"' : ''} data-drop="${T('放這裡：同時做', 'Drop here: same time')}" role="button" tabindex="0" title="${esc(tip)}" aria-label="${esc(stName(s))}">${!run && !pv && by.has(s.id) ? `<span class="fe-wn">${T('看一下', 'Look')}</span>` : ''}${pv === 'new' ? `<span class="fe-wn ai">${T('AI 提的', 'From AI')}</span>` : ''}<h3><span class="fe-no">${pv === 'new' ? '＋' : s._n || numOf(s)}</span><b data-nt>${esc(stName(s))}</b>${releaseBadge(s)}<span class="w" data-nt>${esc(l1)}</span></h3>${skillBadge}${r ? `<p class="st" data-nt>${esc(r.t)}</p>` : `${l2 ? `<p>${esc(l2)}</p>` : ''}${l3 && !(tight && l2) ? `<p class="g">${I.lock}<span data-nt>${esc(l3)}</span></p>` : ''}`}${free ? `<button type="button" class="pl r" data-plus="after" title="${T('接在後面加一步', 'Add a step after')}" aria-label="${T('接在後面加一步', 'Add a step after')}">＋</button><span class="pl b two2"><button type="button" data-plus="with" title="${T('加一步跟它同時做', 'Add a step at the same time')}">${T('＋ 同時做', '＋ Same time')}</button><button type="button" data-plus="dec" title="${T('後面問一題，答案不同走不同步驟', 'Ask a question; each answer takes its own steps')}">${T('＋ 決策點', '＋ Decision')}</button></span>` : ''}</div>`;
    }
    function seqHtml(seq, by, run, tight, pick) {
      return `<div class="fe-lane">${seq.map(x => (x.par ? `<div class="fe-stage par"><span class="tag">${T('同時做，都過才往下', 'At the same time; all must pass')}</span>${x.par.map(l => seqHtml(l, by, run, tight || x.par.length >= 3, pick)).join('')}</div>` : x.opts ? `<div class="fe-dbox">${nodeHtml(x, by, run, tight)}<div class="fe-brs">${x.opts.map(o => { const c = pick?.[x.id]; return `<div class="fe-br${c ? (c === o.id ? ' pk' : ' dim') : ''}"><button type="button" class="fe-pill" data-o="${esc(o.id)}" data-dec="${esc(x.id)}" title="${esc(o.t) + (run ? '' : '\n' + T('拖一格到這裡，就放進這條', 'Drop a step here to put it on this branch'))}"><span data-nt>${esc(o.t || '？')}</span></button>${o.seq.length ? seqHtml(o.seq, by, run, tight, pick) : run || !edit || x._prop ? '' : `<button type="button" class="fe-pl0" data-ins="${insBtn(o.seq, 0)}" title="${T('這條加一步', 'Add a step')}" aria-label="${T('這條加一步', 'Add a step')}">＋</button>`}${o.end ? `<span class="fe-endp" data-end="${esc(o.id)}">${T('結束', 'End')}</span>` : ''}</div>`; }).join('')}</div></div>` : nodeHtml(x, by, run, tight))).join('')}</div>`;
    }
    function mapHtml(by, run, tree = root, pick = null, list = steps()) {
      const inner = tree ? seqHtml(tree, by, run, false, pick) : `<div class="fe-lane">${Tree().columns(list, edgesOf).map(c => `<div class="fe-stage">${c.map(s => nodeHtml(s, by, run, c.length >= 3)).join('')}</div>`).join('')}</div>`;
      return `<div class="fe-mapwrap"><div class="fe-mapnav" hidden><button type="button" class="btn small" data-scr="-1" aria-label="${T('往左', 'Left')}">‹</button><button type="button" class="btn small" data-scr="1" aria-label="${T('往右', 'Right')}">›</button><button type="button" class="btn small" data-fit aria-pressed="${!!st.fit}">${st.fit ? T('原來大小', 'Full size') : T('整條看', 'Fit all')}</button><span class="pos"></span></div><div class="fe-map${run ? ' run' : ''}"><div class="fe-scale"><div class="fe-stages">${inner}<svg aria-hidden="true"></svg></div></div></div><div class="fe-tip" hidden></div></div>`;
    }
    // 畫線：實線往下走、虛線退回（上面那排從上方繞、下面那排從下方繞，高度錯開）；決策點從答案標籤出發
    function edges(box = host, list = steps(), tree = root) {
      const wrap = box.querySelector('.fe-stages'); if (!wrap) return;
      const rc = n => { if (!n) return null; let l = 0, t = 0; for (let e = n; e && e !== wrap; e = e.offsetParent) { l += e.offsetLeft; t += e.offsetTop; } return { l, t, r: l + n.offsetWidth, bt: t + n.offsetHeight, m: t + n.offsetHeight / 2, x: l + n.offsetWidth / 2 }; };
      const rect = s => rc(wrap.querySelector(`.fe-node[data-id="${CSS.escape(s.id)}"]`)), pill = (id, o) => rc(wrap.querySelector(`.fe-pill[data-dec="${CSS.escape(id)}"][data-o="${CSS.escape(o)}"]`)), endp = o => rc(wrap.querySelector(`[data-end="${CSS.escape(o)}"]`));
      const of = id => list.find(x => x.id === id), k = 'fe' + (mount.n = (mount.n || 0) + 1);
      let h = `<defs>${[['a', 'var(--muted)'], ['b', '#d97706']].map(([i, c]) => `<marker id="${k}${i}" viewBox="0 0 8 8" markerWidth="7" markerHeight="7" refX="7" refY="4" orient="auto"><path d="M0 0 8 4 0 8z" fill="${c}" stroke="none"/></marker>`).join('')}</defs>`, up = 0, down = 0;
      const go = (f, t, cls = 'go', tip = '') => { if (!f || !t) return; const x0 = Math.max(f.r, t.l - 46), c = Math.max(14, (t.l - x0) / 2), d = `M${f.r} ${f.m} H${x0} C${x0 + c} ${f.m} ${t.l - c} ${t.m} ${t.l - 2} ${t.m}`; h += `<path class="${cls}" d="${d}" marker-end="url(#${k}a)"/>${tip ? `<path class="hit" d="${d}" data-tip="${esc(tip)}"/>` : ''}`; };
      const lay = tree && Tree().layout(tree), from = e => (tree && e.opt ? pill(e.id, e.opt) : of(e.id) && rect(of(e.id)));
      const all = list.map(rect).filter(Boolean), mid = all.reduce((a, q) => a + q.m, 0) / (all.length || 1);
      for (const s of list) {
        const t = rect(s); if (!t) continue;
        for (const e of lay ? lay.edges.get(s.id) || [] : Tree().direct(list, edgesOf, s)) go(from(e), t, 'go', !lay && e.opt ? T(`選「${of(e.id)?.opts?.find(o => o.id === e.opt)?.t || '？'}」才走`, `When “${of(e.id)?.opts?.find(o => o.id === e.opt)?.t || '?'}”`) : '');
        if (lay && s.opts) for (const o of s.opts) { go(t, pill(s.id, o.id)); if (o.end) for (const e of o.exits || []) go(from(e), endp(o.id)); }
        if (!rs(s, 'ok').some(x => x.who.length) && !s.back) continue;
        const b = s.back || { to: 'prev' }, set = ancestorsOf(list, s.id), to = b.to !== 'prev' && of(b.to) ? [b.to] : directDeps(list, s);
        for (const id of to) {
          const f = id !== s.id && set.has(id) && rect(of(id)); if (!f) continue;
          const btw = all.filter(a => a.x >= f.x - 2 && a.x <= t.x + 2), above = t.m < mid - 4 || (btw.every(a => a.t >= t.t - 4) && btw.some(a => a.t > t.bt) );
          const y = above ? Math.min(...btw.map(a => a.t)) - 56 - 12 * (up++ % 2) : Math.max(...btw.map(a => a.bt)) + 22 + 14 * (down++ % 3), d = above ? `M${t.x + 64} ${t.t} C${t.x + 64} ${y} ${f.x + 18} ${y} ${f.x + 18} ${f.t - 2}` : `M${t.x - 18} ${t.bt} C${t.x - 18} ${y + 10} ${f.x + 18} ${y + 10} ${f.x + 18} ${f.bt + 2}`;
          const tip = of(id).opts ? T(`「${stName(s)}」不同意就重選「${stName(of(id))}」`, `"${stName(s)}" rejected → choose again: "${stName(of(id))}"`) : T(`「${stName(s)}」不同意退回「${stName(of(id))}」`, `"${stName(s)}" rejected → "${stName(of(id))}"`);
          h += `<path class="bk" d="${d}" marker-end="url(#${k}b)"/><path class="hit" d="${d}" data-tip="${esc(tip)}"/>`;
        }
      }
      wrap.querySelector(':scope > svg').innerHTML = h;
      fit(box);
    }
    function fit(box = host) {
      const map = box.querySelector('.fe-map'), scale = box.querySelector('.fe-scale'), inner = box.querySelector('.fe-stages'), nav = box.querySelector('.fe-mapnav'); if (!map) return;
      inner.style.transform = ''; scale.style.width = scale.style.height = '';
      const pad = parseFloat(getComputedStyle(map).paddingLeft) * 2, w = inner.offsetWidth, h = inner.offsetHeight, room = map.clientWidth - pad, over = inner.scrollWidth > room + 2 || w > room + 2;
      if (st.fit === undefined && (peek || steps().some(x => x.opts))) { st.fit = true; const b = nav.querySelector('[data-fit]'); b.setAttribute('aria-pressed', 'true'); b.textContent = T('原來大小', 'Full size'); }
      if (st.fit && over) { const z = Math.max(.62, Math.min(1, room / w)); inner.style.transform = `scale(${z})`; scale.style.width = w * z + 'px'; scale.style.height = h * z + 'px'; }
      nav.hidden = !(over || st.fit); nav.querySelectorAll('[data-scr]').forEach(b => { b.hidden = !!st.fit; });
      where(box);
    }
    function where(box = host) {
      const map = box.querySelector('.fe-map'), pos = box.querySelector('.fe-mapnav .pos'); if (!map) return;
      const v = map.getBoundingClientRect(), all = [...box.querySelectorAll('.fe-node')], seen = all.map((n, i) => [i, n.getBoundingClientRect()]).filter(([, r]) => r.left + r.width / 2 > v.left && r.left + r.width / 2 < v.right).map(([i]) => i + 1);
      pos.textContent = seen.length ? T(`第 ${Math.min(...seen)}–${Math.max(...seen)} 步／共 ${all.length} 步`, `${Math.min(...seen)}–${Math.max(...seen)} of ${all.length}`) : '';
    }

    // ---------- 抽屜 ----------
    const chip = (on, label, act, v, dis, why = '') => `<button type="button" class="fe-chip" aria-pressed="${!!on}" data-c="${act}" data-v="${esc(v)}"${dis ? ` disabled title="${esc(why)}"` : ''}><span data-nt>${esc(label)}</span></button>`;
    const seg = (sel, act, list) => `<span class="fe-seg">${list.map(([v, l]) => `<button type="button" aria-pressed="${String(sel) === String(v)}" data-c="${act}" data-v="${esc(v)}">${esc(l)}</button>`).join('')}</span>`;
    const field = (title, html) => `<div class="fe-f"><b>${title}</b>${html}</div>`;
    const POOL = () => { const p = opts.people || [], r = (opts.roles || []).filter(x => x.humans || x.ais); return { humans: p.filter(x => x.kind === 'human'), ais: p.filter(x => x.kind !== 'human'), roles: r }; };
    const tooMany = (key, list, sel) => { const keep = list.filter(x => sel.includes(x.v)), rest = list.filter(x => !sel.includes(x.v)); if (list.length <= 14 || more.has(key)) return { show: list, left: 0 }; const show = [...keep, ...rest.slice(0, Math.max(0, 12 - keep.length))]; return { show: list.filter(x => show.includes(x)), left: list.length - show.length }; };
    // 挑人：humanOnly＝只能選人（AI 灰色）；special＝專案負責人、提出的人
    function whoChips(sel, act, { humanOnly = false, special = [], roles = true, ais = true } = {}) {
      const p = POOL(), on = sel.map(keyOf), list = [...special.map(w => ({ v: keyOf(w), l: at(w) })), ...p.humans.map(x => ({ v: 'person:' + x.id, l: at({ kind: 'person', id: x.id }) })), ...(roles ? p.roles.map(x => ({ v: 'role:' + x.id, l: at({ kind: 'role', id: x.id }), off: humanOnly && !x.humans })) : []), ...(ais ? p.ais.map(x => ({ v: 'person:' + x.id, l: at({ kind: 'person', id: x.id }), off: humanOnly })) : [])];
      for (const k of on) if (!list.some(x => x.v === k)) list.unshift({ v: k, l: at(refOf(k)) });
      const { show, left } = tooMany(act, list, on);
      return `<div class="fe-chips">${show.map(x => chip(on.includes(x.v), x.l, act, x.v, x.off && !on.includes(x.v), T('AI 不能按同意', 'AI cannot approve'))).join('')}${left ? `<button type="button" class="fe-chip more" data-c="more" data-v="${act}">${T(`其他 ${left} 位…`, `${left} more…`)}</button>` : ''}</div>`;
    }
    const LEAD = { kind: 'lead' }, REQ = { kind: 'requester' };
    const peopleOnly = (sel, act) => whoChips(sel, act, { humanOnly: true, special: [LEAD], roles: false, ais: false });
    // 前面會交的東西（挑「開始前要有」用）
    const upstream = s => [...new Set(anc(s).filter(u => !u.opts).flatMap(u => { const p = parseNow(u); return [...p.io.map(x => x.label), ...(p.actions.length ? [F().ITEMS.req] : []), ...(u.raw.action === 'commit' || u.raw.completion === 'shaReported' ? [F().ITEMS.sha] : []), ...(u.raw.completion === 'diffUploaded' ? [F().ITEMS.diff] : [])]; }))];
    const daysSeg = (h, act) => seg(h, act, [...new Set([24, 48, 72, 168, h])].sort((a, b) => a - b).map(v => [v, span(v)]));
    function backFields(s) {
      const b = s.back || { to: 'prev', max: null, escalate: null }, a = anc(s);
      return field(T('不同意退回哪一步', 'If rejected, back to'), `<div class="fe-chips">${a.length ? chip(b.to === 'prev' || !stepOf(b.to), T('前一步', 'Previous step'), 'back', 'prev') : ''}${a.map(u => chip(b.to === u.id, u.opts ? T(`重選：${stName(u)}`, `Again: ${stName(u)}`) : stName(u), 'back', u.id)).join('')}${chip(b.to === s.id || !a.length, T('這一步重做', 'Redo this step'), 'back', s.id)}${b.to !== 'prev' && b.to !== s.id && stepOf(b.to) && !a.some(u => u.id === b.to) ? chip(true, stName(stepOf(b.to)), 'back', b.to) : ''}</div>`)
        + field(T('最多退回幾次', 'How many times'), seg(b.max || 0, 'max', [...new Set([1, 2, 3, b.max || 0])].filter(Boolean).sort((x, y) => x - y).map(v => [v, String(v)]).concat([[0, T('沒上限', 'No limit')]])))
        + (b.max ? field(T('再不過找誰', 'Then who decides'), peopleOnly([b.escalate || LEAD], 'over')) : '');
    }
    function editorHtml(s, e) {
      const x = e.x, foot = rm => `<div class="fe-rf">${rm ? `<button type="button" class="link danger" data-c="rm">${T('拿掉這條', 'Remove')}</button>` : '<span></span>'}<button type="button" class="btn small" data-c="done">${T('好了', 'Done')}</button></div>`;
      const body = {
        give: () => field(T('做完要交什麼', 'What to hand in'), `<input type="text" data-t maxlength="180" value="${esc(x.t)}" placeholder="${T('例如：測試報告', 'e.g. test report')}">`),
        need: () => { const up = upstream(s), all = [...new Set([...up, ...x.items])]; return field(T('開始前要有（選前面會交的）', 'Needed before it starts'), all.length ? `<div class="fe-chips">${all.map(t => chip(x.items.includes(t), t, 'bt', t)).join('')}</div>` : `<span class="muted small">${T('前面還沒有步驟會交東西，先在前面的步驟加「要交的東西」。', 'No earlier step hands anything in yet.')}</span>`); },
        check: () => { const j = judgeFor(s, x), mode = x.judge?.mode || 'auto'; return field(T('檢查什麼', 'What to check'), `<input type="text" data-t maxlength="200" value="${esc(x.t)}" placeholder="${T('例如：沒有錯字', 'e.g. no typos')}">`) + field(T('誰判', 'Who judges'), seg(mode, 'judge', [['auto', T('自動', 'Auto')], ['ai', T('別的 AI', 'Another AI')], ['aiThenHuman', T('AI 先判、人看', 'AI, then a person')], ['human', T('人看', 'A person')], ['self', T('做的人自己確認', 'The doer')]]) + `<div class="muted small">${T('現在是：', 'Now: ')}<span data-nt>${esc(judgeText(s, x))}</span></div>`) + (['human', 'aiThenHuman'].includes(mode) ? field(T('哪一位看', 'Who checks'), peopleOnly(j.human || [LEAD], 'by')) : ''); },
        ok: () => field(T('誰同意（只能選人）', 'Who approves (people only)'), whoChips(x.who, 'okw', { humanOnly: true, special: [LEAD, REQ] })) + (x.who.length > 1 || x.who[0]?.kind === 'role' ? field(T('要幾位', 'How many'), seg(x.mode === 'count' ? 'count' : x.mode, 'mode', [['all', T('全部', 'All')], ['any', T('任一位', 'Any one')], ...(x.mode === 'count' ? [['count', T(`${x.count} 位`, String(x.count))]] : [])])) : '') + (x === rs(s, 'ok').at(-1) ? backFields(s) : ''),
        back: () => backFields(s),
        gate: () => { const list = gateSteps(s), t = stepOf(x.step); return field(T('等哪一步', 'Which step'), list.length ? `<div class="fe-chips">${list.map(y => chip(x.step === y.id, stName(y), 'gs', y.id)).join('')}</div>` : `<p class="muted small">${T('別的步驟都不用審查、也不是自動步驟', 'No other step has a review or runs automatically')}</p>`)
          + (t ? field(T('要符合什麼', 'What must pass'), seg(x.fact, 'gf', [...(hasReview(t) ? [['review', gateWhat(t, 'review')]] : []), ...(t.raw.auto ? [['auto', gateWhat(t, 'auto')]] : [])])) : '')
          + `<p class="muted small">${T('平台在標完成時查，沒過就擋、說缺什麼；有這條的步驟不能跳過。專案負責人或卡片負責人（人類）可以寫原因放行。', 'Checked when the step is marked done. Only the project lead or card owner (people) can release it with a reason.')}</p>`; },
        act: () => field(x.type === 'ask' ? T('先問誰（只能選人）', 'Who to ask (people only)') : T('誰確認（只能選人）', 'Who confirms (people only)'), whoChips(x.type === 'ask' ? x.who : x.confirm, 'actw', { humanOnly: true, special: [LEAD, REQ] })) + (x.type === 'ask' ? field(T('最多幾輪', 'Rounds'), seg(x.maxRounds || 0, 'rounds', [[1, '1'], [2, '2'], [3, '3'], [0, T('不限', 'No limit')]])) + field(T('沒人答的時候', 'If nobody answers'), seg(x.noAnswer, 'noans', [['wait', T('一直等', 'Wait')], ['assume', T('照建議做', 'Go with the suggestion')]])) : ''),
        late: () => field(T('幾天沒動', 'After how long'), daysSeg(x.hours, 'd')) + field(T('提醒誰', 'Remind'), whoChips([x.notify], 'lw', { special: [LEAD, REQ] })) + (x.then ? field(T('再過多久找別人', 'Then after'), daysSeg(x.then.hours, 'd2')) + field(T('找誰', 'Find'), whoChips([x.then.who], 'lw2', { special: [LEAD, REQ] })) + `<button type="button" class="link" data-c="rm2">${T('拿掉第二段', 'Remove the second reminder')}</button>` : `<button type="button" class="link" data-c="add2">${T('＋ 再找第二個人（選配）', '＋ Then find someone else (optional)')}</button>`),
        review: () => { const r = s.raw.review, roleIds = (opts.roles || []).map(z => ({ v: z.id, l: z.name })), mem = (opts.people || []).map(z => ({ v: z.id, l: z.name })), pick = (list, key) => { const sel = r[key] || [], { show, left } = tooMany(key, list, sel); return `<div class="fe-chips">${show.map(z => chip(sel.includes(z.v), z.l, 'rv-' + key, z.v)).join('')}${left ? `<button type="button" class="fe-chip more" data-c="more" data-v="${key}">${T(`其他 ${left} 位…`, `${left} more…`)}</button>` : ''}</div>`; };
          return field(T('誰可以審', 'Who can review'), seg(r.who || 'any', 'rvw', Object.entries(RW))) + (r.who === 'roles' ? field(T('哪些角色', 'Which roles'), pick(roleIds, 'roles')) : r.who === 'members' ? field(T('哪些成員', 'Which members'), pick(mem, 'members')) : '') + field(T('要幾位', 'How many'), seg(r.need, 'rvn', [[1, '1'], [2, '2']]) + (r.need === 2 && r.who !== 'ai' ? ` <label class="fe-inl"><input type="checkbox" data-rvh${r.needHuman ? ' checked' : ''}> ${T('至少 1 位是人', 'at least 1 person')}</label>` : '')) + field(T('要多不一樣', 'How different'), seg(r.differ || 'any', 'rvd', Object.entries(RD))) + field(T('什麼時候不用審', 'When to skip'), seg(r.skipWhen || 'never', 'rvs', Object.entries(RS))) + `<p class="muted small">${T('🔒 審查的人不能是做的人。共用設定留在專案設定 › 審查。', '🔒 The doer cannot review. Shared settings are in Project settings › Review.')}</p>`; },
        hook: () => { const h = e.h, p = POOL(), tos = [{ kind: 'lead' }, ...p.humans.map(z => ({ kind: 'person', id: z.id })), ...p.roles.map(z => ({ kind: 'role', id: z.id }))], list = [{ v: 'group:', l: T('專案群組', 'Project group') }, ...ext().connections.map(c => ({ v: 'conn:' + c.id, l: c.name })), ...tos.map(w => ({ v: keyOf(w), l: at(w) }))], on = h.to ? [keyOf(h.to)] : [], { show, left } = tooMany('hto', list, on);
          return field(T('什麼時候', 'When'), seg(h.ev, 'hev', Object.entries(EV))) + field(T('通知誰', 'Notify'), `<div class="fe-chips">${show.map(z => chip(on.includes(z.v), z.l, 'hto', z.v)).join('')}${left ? `<button type="button" class="fe-chip more" data-c="more" data-v="hto">${T(`其他 ${left} 位…`, `${left} more…`)}</button>` : ''}</div><span class="muted small">${ext().connections.length ? T('連線的網址和金鑰在專案設定，這裡只挑名稱。', 'URLs and keys live in project settings.') : T('要送到外面（webhook、API），先到專案設定 › 連線與腳本加一個。', 'Add a connection in project settings first.')}${T('通知不擋流程，送失敗會記在卡片上。', ' Notifications never block; failures are logged on the card.')}</span>`); },
        bad: () => { const p = problemOf(s, x); return field(T('這一條', 'This line'), `<input type="text" data-raw maxlength="200" value="${esc(x.line.text)}">`) + `<p class="fe-warn">${esc(p?.message || '')}</p><div class="fe-chips">${(p?.fixes || []).map((f, i) => `<button type="button" class="btn small" data-c="fix" data-v="${i}">${esc(f.label)}</button>`).join('')}</div>`; },
        guard: () => { const a = s.raw.approval || {}, ids = a.eligibleIds || [], off = a.required === false; return (off ? `<p class="fe-warn">${T('平台保護關著：AI 做完就會直接做這一步，不會先問人。', 'Protection is off: this step runs without asking anyone.')}</p>` : field(T('誰同意（沒選＝專案裡的人都可以）', 'Who approves (none = anyone in the project)'), whoChips(ids.map(id => ({ kind: 'person', id })), 'gd', { roles: false, ais: false })) + field(T('要幾位', 'How many'), seg(a.count || 1, 'gdn', [[1, '1'], [2, '2']])) + `<p class="muted small">${T('不同意可以：退回前一步、先擋著、停掉，都要寫原因。', 'To refuse: go back one step, hold it, or stop the card. A reason is required.')}</p>`); },
      }[e.k]();
      return `<div class="fe-r open" data-rule="${esc(e.id)}">${body}${foot(!['guard'].includes(e.k))}</div>`;
    }
    // 關掉平台保護：跟其他設定分開，放抽屜最下面
    const guardOff = s => { if (!s.guard || st.open !== 'guard') return ''; const off = s.raw.approval?.required === false; return (s.guard.action ? (off ? `<button type="button" class="btn small" data-c="guard">${esc(s.guard.action)}</button>` : `<div class="fe-red"><b>${T('關掉這個同意', 'Turn this approval off')}</b><p>${T('關掉後 AI 做完就會直接做這一步，不再問人；之後可以再打開。', 'When off, the AI goes straight ahead without asking; you can turn it back on later.')}</p><button type="button" class="btn small danger-outline" data-c="guard">${T('關掉這個同意…', 'Turn it off…')}</button></div>`) : ''); };
    const mates = s => { if (!root) return []; const l = loc(s); return l.par ? l.par.par.filter(q => q !== l.seq && !q.includes(s)).flatMap(flat).filter(x => !x.opts) : []; };
    const canMv = (s, d) => { if (!root) return false; const q = loc(s).seq; return !!q[q.indexOf(s) + d]; };
    const withChips = s => { const q = loc(s).seq, i = q.indexOf(s), m = mates(s), near = [q[i - 1], q[i + 1]].filter(x => x && !x.par && !x.opts); return `<div class="fe-chips">${chip(!m.length, T('沒有，自己一格', 'Nobody'), 'alone', '')}${m.map(x => chip(true, stName(x), 'alone', '')).join('')}${m.length ? '' : near.map(x => chip(false, stName(x), 'with', x.id)).join('')}</div>`; };
    // 放在哪條：決策點的某個答案，或大家都走
    const pathChips = s => { const decs = steps().filter(x => x.opts && !flat([s]).includes(x)), l = loc(s); return decs.length ? field(T('放在哪條', 'Which branch'), `<div class="fe-chips">${chip(!l.opt, T('大家都走', 'Everyone'), 'into', '')}${decs.flatMap(d => d.opts.map(o => chip(l.opt === o, `${stName(d)}→ ${o.t || '？'}`, 'into', d.id + '/' + o.id))).join('')}</div>`) : ''; };
    const depChips = s => { const later = new Set(steps().filter(x => ancestorsOf(steps(), x.id).has(s.id)).map(x => x.id)); return `<div class="fe-chips">${steps().filter(x => x !== s && !later.has(x.id)).map(x => chip(depsIn(steps(), s).includes(x.id), stName(x), 'dep', x.id)).join('')}</div><span class="muted small">${T('選好的都做完，這一步才開始。', 'This step starts when all of these are done.')}</span>`; };
    const headHtml = (s, icon, ph) => `<div class="dh">${icon}<input data-name maxlength="40" value="${esc(s.name)}" placeholder="${ph}" aria-label="${ph}"><button type="button" class="ic" data-c="mv" data-v="-1"${canMv(s, -1) ? '' : ' disabled'} title="${T('往前移', 'Move back')}" aria-label="${T('往前移', 'Move back')}">${I.left}</button><button type="button" class="ic" data-c="mv" data-v="1"${canMv(s, 1) ? '' : ' disabled'} title="${T('往後移', 'Move on')}" aria-label="${T('往後移', 'Move on')}">${I.right}</button><button type="button" class="ic" data-c="del"${flat([s]).length < steps().length ? '' : ' disabled'} title="${T('刪掉', 'Delete')}" aria-label="${T('刪掉', 'Delete')}">${I.trash}</button><button type="button" class="ic" data-c="close" title="${T('關掉', 'Close')}" aria-label="${T('關掉', 'Close')}">${I.x}</button></div>`;
    const hookGrp = (s, row) => { const l = entries(s).filter(e => e.k === 'hook'); return l.length ? `<h4>${T('通知', 'Notifications')}</h4>${l.map(row).join('')}` : ''; };
    // AI 直接選：哪隻 AI（某一隻或某角色裡的 AI）、等幾分鐘；固定的黃框提醒
    function aiFields(s, ais) {
      const cur = s.aiSel ? keyOf(s.aiSel.who) : '', wait = s.aiSel?.waitMin || s.aiWait || 10, { show, left } = tooMany('aiwho', ais.map(w => ({ v: keyOf(w), l: at(w) })), cur ? [cur] : []);
      return field(T('哪一隻 AI', 'Which AI'), ais.length ? `<div class="fe-chips">${show.map(z => chip(cur === z.v, z.l, 'aiwho', z.v)).join('')}${left ? `<button type="button" class="fe-chip more" data-c="more" data-v="aiwho">${T(`其他 ${left} 位…`, `${left} more…`)}</button>` : ''}</div><span class="muted small">${T('選角色時，角色裡要剛好一隻 AI，存檔時會檢查。', 'A role must have exactly one AI; checked on save.')}</span>` : `<span class="muted small">${T('專案裡還沒有 AI。', 'No AI in this project yet.')}</span>`)
        + field(T('等幾分鐘沒選就改請人', 'Minutes before asking a person'), seg(wait, 'aiwait', [...new Set([5, 10, 30, 60, wait])].sort((x, y) => x - y).map(m => [m, T(`${m} 分鐘`, `${m} min`)])))
        + `<div class="fe-aiwarn" role="note">${T('哪個答案它都能選，包含會讓流程結束的（標紅色「結束」的答案）。它如果也是前一步的人，中間沒有第二個人看。', 'It may pick any answer, including ones that end the flow (marked “End” in red). If it also did the previous step, nobody else looks in between.')}<br>${T('提交、推主分支、部署、遷移的同意不是決策點，還是只有人能按。只對之後開始的卡生效。', 'Approvals for commit, push, deploy and migration are not decisions: only people can approve them. Applies to cards started after saving.')}</div>`;
    }
    // 平台照規則選（從上往下第一條符合的算；全部下拉）
    const RFIELDS = [['cardType', T('卡片類型', 'Card type')], ['ownerRole', T('負責人角色', 'Owner role')], ['attachments', T('附件', 'Attachments')], ['stepHandin', T('前面步驟交件', 'Earlier hand-in')], ['prevDecision', T('前面決策點', 'Earlier decision')]];
    const RITEMS = [['sha', T('版本（SHA）', 'Version (SHA)')], ['diff', T('程式比較', 'Code diff')], ['tests', T('測試報告', 'Test report')], ['req', T('確認過的需求', 'Confirmed request')], ['spec', T('規格文件', 'Spec document')], ['link', T('連結', 'Link')], ['written', T('文字／文件', 'Written / doc')]];
    const newRule = s => ({ id: uid(), when: { field: 'cardType', op: 'is', value: '工作' }, optionId: s.opts[0]?.id || '' });
    function ruleProblem(s, r, idx) {
      const n = idx + 1, w = r.when || {};
      if (!s.opts.some(o => o.id === r.optionId)) return T(`第 ${n} 條的答案被刪掉了，請重新選。`, `Rule ${n}: answer was deleted.`);
      if (w.field === 'stepHandin') {
        const t = stepOf(w.stepId);
        if (!t || t.id === s.id || t.opts) return T(`第 ${n} 條用到的步驟已經不在流程裡，請改掉或刪掉這一條才能存。`, `Rule ${n}: step is no longer in this workflow.`);
      }
      if (w.field === 'prevDecision') {
        const t = stepOf(w.stepId);
        if (!t || t.id === s.id || !t.opts) return T(`第 ${n} 條用到的決策點已經不在流程裡，請改掉或刪掉這一條才能存。`, `Rule ${n}: decision is no longer in this workflow.`);
        if (!t.opts.some(o => o.id === w.value)) return T(`第 ${n} 條用到的決策點答案被刪掉了，請重新選。`, `Rule ${n}: decision answer was deleted.`);
      }
      return null;
    }
    function rulesFields(s) {
      const cfg = s.decRules || (s.decRules = { items: [newRule(s)], fallback: { kind: 'human' } });
      const workSteps = steps().filter(x => x.id !== s.id && !x.opts);
      const decSteps = steps().filter(x => x.id !== s.id && x.opts);
      const roleOpts = (opts.roles || []).map(r => [r.id, r.name || r.id]);
      const sel = (rc, i, list, val, badOpt = '') => `<select data-rc="${rc}" data-ri="${i}">${badOpt}${list.map(([v, l]) => `<option value="${esc(v)}"${v === val ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
      const rows = cfg.items.map((r, i) => {
        const w = r.when || {}, f = w.field || 'cardType', err = ruleProblem(s, r, i);
        const ops = (f === 'attachments' || f === 'stepHandin') ? [['has', T('有', 'has')], ['hasNone', T('沒有', 'no')]] : [['is', T('是', 'is')], ['isNot', T('不是', 'is not')]];
        let valHtml = '';
        if (f === 'cardType') valHtml = sel('val', i, [['工作', T('工作', 'Work')], ['阻塞', T('阻塞', 'Blocker')], ['決策', T('決策', 'Decision')]], w.value);
        else if (f === 'ownerRole') valHtml = sel('val', i, roleOpts.length ? roleOpts : [['PG', 'PG']], w.value);
        else if (f === 'attachments') valHtml = sel('kind', i, [['any', T('附件', 'attachment')], ['image', T('附圖片', 'image')]], w.kind || 'any');
        else if (f === 'stepHandin') {
          const miss = !workSteps.some(x => x.id === w.stepId) ? `<option value="${esc(w.stepId || '')}" selected>${T('（步驟已刪）', '(Deleted)')}</option>` : '';
          valHtml = sel('step', i, workSteps.map(x => [x.id, stName(x)]), w.stepId, miss) + sel('item', i, RITEMS, w.itemKey || 'sha');
        } else if (f === 'prevDecision') {
          const t = stepOf(w.stepId), missS = !t?.opts ? `<option value="${esc(w.stepId || '')}" selected>${T('（決策點已刪）', '(Deleted)')}</option>` : '';
          const tOpts = (t?.opts || []).map(o => [o.id, o.t || '？']), missO = t?.opts && !t.opts.some(o => o.id === w.value) ? `<option value="${esc(w.value || '')}" selected>${T('（答案已刪）', '(Deleted)')}</option>` : '';
          valHtml = sel('step', i, decSteps.map(x => [x.id, stName(x)]), w.stepId, missS) + sel('val', i, tOpts, w.value, missO);
        }
        const missAns = !s.opts.some(o => o.id === r.optionId) ? `<option value="${esc(r.optionId || '')}" selected>${T('（答案已刪）', '(Deleted)')}</option>` : '';
        const ansHtml = sel('opt', i, s.opts.map(o => [o.id, (o.t || '？') + (o.end ? T('（結束）', ' (End)') : '')]), r.optionId, missAns);
        return `<div class="fe-rrow${err ? ' bad' : ''}"><div class="fe-rline"><span class="fe-rnum">${i + 1}</span>${sel('field', i, RFIELDS, f)}${sel('op', i, ops, w.op)}${valHtml}<span class="fe-rarr">→</span>${ansHtml}<span class="fe-rmv">${i > 0 ? `<button type="button" class="ic" data-c="rmv" data-v="${i}:-1" title="${T('往上移', 'Move up')}">↑</button>` : ''}${i < cfg.items.length - 1 ? `<button type="button" class="ic" data-c="rmv" data-v="${i}:1" title="${T('往下移', 'Move down')}">↓</button>` : ''}<button type="button" class="ic" data-c="rrm" data-v="${i}"${cfg.items.length <= 1 ? ' disabled' : ''} title="${T('刪掉這條規則', 'Delete rule')}">×</button></span></div>${err ? `<p class="fe-rerr">${esc(err)}</p>` : ''}</div>`;
      }).join('');
      const fb = cfg.fallback || { kind: 'human' };
      const fbMiss = fb.kind === 'option' && !s.opts.some(o => o.id === fb.optionId) ? `<option value="${esc(fb.optionId || '')}" selected>${T('（答案已刪）', '(Deleted)')}</option>` : '';
      return field(T('規則（從上往下，第一條符合的算）', 'Rules (top to bottom, first match wins)'), `<div class="fe-rlist">${rows}</div>${cfg.items.length < 10 ? `<button type="button" class="fe-addstep" data-c="radd">${T('＋ 加一條規則', '＋ Add a rule')}</button>` : ''}<p class="muted small">${T('照卡片上查得到的資料選，不經過 AI，選了馬上往下走。', 'Evaluated from card data without AI; moves on immediately when matched.')}</p>`)
        + field(T('都不符合時', 'If no rule matches'), seg(fb.kind, 'fbkind', [['human', T('交給人選', 'Ask a person')], ['option', T('固定選答案', 'Fixed answer')]]) + (fb.kind === 'option' ? `<div class="fe-fbopt">${sel('fbopt', 0, s.opts.map(o => [o.id, (o.t || '？') + (o.end ? T('（結束）', ' (End)') : '')]), fb.optionId, fbMiss)}</div>` : ''));
    }
    function collectionTriggerFields(config, people) {
      const start = config.start || {}, schedule = start.schedule;
      const lock = opts.collectionManager === false ? ' disabled' : '';
      const checked = on => on ? ' checked' : '';
      const choice = (value, label, current) => `<option value="${esc(value)}"${value === current ? ' selected' : ''}>${esc(label)}</option>`;
      const check = (key, label, on) => `<label class="fe-collection-option"><input type="checkbox" data-batch="${key}"${checked(on)}${lock}> ${label}</label>`;
      const targets = opts.emergencyFlows?.() || [], urgent = config.urgent;
      return `<fieldset><legend>${T('什麼時候開始這一批', 'When this batch starts')}</legend>
        <p class="small muted">${T('可多選。第一個達成的條件會鎖住名單並開始派工。', 'Select any. The first match freezes the list and starts the workflow.')}</p>
        ${check('count', T('湊滿指定張數', 'Reach the card count'), start.count)}
        ${start.count ? `<label class="field"><span>${T('張數', 'Cards')}</span><input data-batch="limit" type="number" min="1" max="500" value="${start.count}"${lock}></label>` : ''}
        ${check('schedule', T('固定時間（台灣時間）', 'At a set time (Taiwan time)'), schedule)}
        ${schedule ? `<div class="fe-collection-time"><select data-batch="period" aria-label="${T('頻率', 'Frequency')}"${lock}>${choice('daily', T('每天', 'Daily'), schedule.period)}${choice('weekly', T('每週', 'Weekly'), schedule.period)}</select><input type="time" data-batch="time" aria-label="${T('時間', 'Time')}" value="${esc(schedule.time)}"${lock}></div>
          ${schedule.period === 'weekly' ? `<div class="fe-collection-days">${[T('日','Sun'), T('一','Mon'), T('二','Tue'), T('三','Wed'), T('四','Thu'), T('五','Fri'), T('六','Sat')].map((key, day) => `<label><input type="checkbox" data-batch="day" value="${day}"${checked(schedule.days?.includes(day))}${lock}>${key}</label>`).join('')}</div>` : ''}` : ''}
        ${check('manual', T('由指定的人手動開始', 'A designated person starts it'), start.manual)}
        ${start.manual ? `<select data-batch="who" aria-label="${T('誰能開批', 'Who can start the batch')}"${lock}>${choice('lead', T('專案負責人', 'Project lead'), start.manual)}${people.map(p => choice(p.id, p.name, start.manual)).join('')}</select>` : ''}
      </fieldset>${opts.emergencyWorkFlow ? '' : `<fieldset><legend>${T('緊急路線', 'Emergency route')}</legend>
        ${check('urgent', T('允許從卡片標緊急', 'Allow marking cards urgent'), urgent)}
        ${urgent ? `<label class="field"><span>${T('緊急卡走哪條流程', 'Emergency workflow')}</span><select data-batch="flow"${lock}>${choice('', T('選擇流程', 'Select a workflow'), urgent.flowId)}${targets.map(f => choice(f.id, f.name, urgent.flowId)).join('')}</select></label>
        <label class="field"><span>${T('誰能標緊急', 'Who can mark urgent')}</span><select data-batch="permission"${lock}>${choice('lead', T('專案負責人', 'Project lead'), urgent.who)}${choice('members', T('有編輯權的成員', 'Members with write access'), urgent.who)}</select></label>` : ''}
      </fieldset>`}`;
    }

    function collectionFields(s) {
      if (!opts.collections) return '';
      const config = flow.collection, on = config?.stepId === s.id;
      const canVerify = steps().some(step => step.raw.action === 'deploy');
      const people = POOL().humans;
      const radio = (field, value, label, selected, disabled = false) => `<label class="fe-collection-option"><input type="radio" name="collection-${esc(s.id)}-${field}" data-collection="${field}" value="${value}"${selected ? ' checked' : ''}${disabled ? ' disabled' : ''}> <span>${label}</span></label>`;
      return `<div class="fe-collection-edit"><label><input type="checkbox" data-collection="point"${on ? ' checked' : ''}> ${T('這一步算拍版', 'This step is the release point')}</label>
        <p class="muted small">${T('走過這一步時記下納入的子卡。一條流程只能有一個拍版點。', 'Records the included child cards. A workflow can have one release point.')}</p>
        ${!on ? '' : `<h4>${T('集合卡設定', 'Collection settings')}</h4>
          <fieldset><legend>${T('後到的卡', 'Cards added later')}</legend>
            ${config.start ? `<p class="small muted">${T('開批後收到的卡會自動移到下一批。', 'Cards that arrive after the batch starts move to the next one.')}</p>
              <label class="field"><span>${T('下一批標題（選填）', 'Next batch title (optional)')}</span><input data-collection-title maxlength="100" value="${esc(config.title || '')}"${opts.collectionManager === false ? ' disabled' : ''}></label>` : `
            ${radio('late', 'keep', T('留在這張，等下次拍版', 'Keep here until the next release point'), config.late === 'keep')}
            ${radio('late', 'move', T('移到下一張集合卡', 'Move to the next collection card'), config.late === 'move')}
            ${config.late === 'move' ? `<label class="field"><span>${T('新集合卡標題（選填）', 'New collection title (optional)')}</span><input data-collection-title maxlength="100" value="${esc(config.title || '')}"></label>` : ''}
            ${radio('late', 'ask', T('問人', 'Ask someone'), config.late === 'ask')}
            ${config.late === 'ask' ? `<label class="field"><span>${T('問誰', 'Who decides')}</span><select data-collection="askId"><option value="">${T('請選擇', 'Select')}</option>${people.map(p => `<option value="${esc(p.id)}"${p.id === config.askId ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>` : ''}
            `}</fieldset><fieldset><legend>${T('納入核對（選用）', 'Inclusion check (optional)')}</legend>
            ${radio('verify', 'none', T('不核對', 'No check'), config.verify !== 'commit')}
            ${radio('verify', 'commit', T('子卡的 commit 要在部署的 SHA 裡', 'Child card commit must be in the deployed SHA'), config.verify === 'commit', !canVerify)}
            ${canVerify ? '' : `<p class="muted small">${T('需要部署步驟才能核對。', 'A deployment step is required to check commits.')}</p>`}
          </fieldset>${collectionTriggerFields(config, people)}`}
      </div>`;
    }

    function decDrawer(s) {
      const inPar = root && loc(s).inPar, row = e => (st.open === e.id ? editorHtml(s, e) : `<div class="fe-r hook"><button type="button" class="sum" data-open="${esc(e.id)}">${I.send}<span data-nt>${entryHtml(s, e)}</span></button></div>`);
      const ais = [...POOL().ais.map(x => ({ kind: 'person', id: x.id })), ...(opts.roles || []).filter(r => r.ais).map(r => ({ kind: 'role', id: r.id }))], cur = s.suggest ? keyOf(s.suggest) : '', { show, left } = tooMany('sug', ais.map(w => ({ v: keyOf(w), l: at(w) })), cur ? [cur] : []);
      const showWho = !(s.mode === 'rules' && s.decRules?.fallback?.kind === 'option');
      return `<aside class="fe-drawer" aria-label="${T('修改決策點', 'Edit decision')}" data-drawer="${esc(s.id)}">${headHtml(s, `<span class="fe-dia">${I.fork}</span>`, T('問什麼？例如：會動資料庫嗎？', 'Ask what? e.g. Does it change the database?'))}<div class="db">
        ${field(T('誰選', 'Who decides'), seg(s.mode || 'human', 'dmode', [['human', T('人選', 'A person')], ['suggest', T('AI 建議、人決定', 'AI suggests, a person decides')], ['ai', T('AI 直接選', 'AI decides')], ['rules', T('平台照規則選', 'By rules')]]))}
        ${s.mode === 'ai' ? aiFields(s, ais) : s.mode === 'rules' ? rulesFields(s) : ''}
        ${showWho ? field(s.mode === 'ai' ? T('AI 沒辦法選時交給誰（只能選人）', 'If the AI cannot decide, ask (people only)') : s.mode === 'rules' ? T('都不符合時交給誰（只能選人）', 'If no rule matches, ask (people only)') : T('誰來選（只能選人）', 'Who chooses (people only)'), whoChips(s.who, 'who', { humanOnly: true, special: [LEAD, REQ], ais: false })) : ''}
        ${s.mode !== 'suggest' ? '' : field(T('哪隻 AI 先建議', 'Which AI suggests'), `<div class="fe-chips">${show.map(z => chip(cur === z.v, z.l, 'sug', z.v)).join('')}${left ? `<button type="button" class="fe-chip more" data-c="more" data-v="sug">${T(`其他 ${left} 位…`, `${left} more…`)}</button>` : ''}</div><span class="muted small">${T('AI 要寫理由，人按了才算。前一步是它做的也能建議。', 'The AI gives a reason; a person decides. It may suggest even if it did the previous step.')}</span>`)}
        ${field(T('答案，各走哪些步驟', 'Answers and their steps'), s.opts.map(o => `<div class="fe-ans"><div class="ah"><input type="text" data-ot="${esc(o.id)}" maxlength="30" value="${esc(o.t)}" placeholder="${T('例如：會', 'e.g. Yes')}" aria-label="${T('答案', 'Answer')}">${(s.mode === 'ai' || s.mode === 'rules') && o.end ? `<span class="fe-endtag">${T('結束', 'End')}</span>` : ''}<button type="button" class="ic" data-c="rmopt" data-v="${esc(o.id)}"${s.opts.length > 2 ? '' : ' disabled'} title="${s.opts.length > 2 ? T('刪掉這個答案', 'Delete this answer') : T('至少要兩個答案', 'At least two answers')}" aria-label="${T('刪掉這個答案', 'Delete this answer')}">${I.trash}</button></div><div class="small" data-nt>${o.seq.length ? o.seq.map(x => (x.par ? T('同時做 ', 'Together: ') + esc(join(flat([x]).map(stName))) : esc(stName(x)))).join(' → ') : `<span class="muted">${T('沒有步驟', 'No steps')}</span>`} ${root ? `<button type="button" class="link small" data-c="addin" data-v="${esc(o.id)}">${T('＋ 加一步', '＋ Add a step')}</button>` : ''}</div>${inPar || !root ? '' : seg(`${o.id}:${o.end ? 1 : ''}`, 'end', [[o.id + ':', T('走完接回後面', 'Joins back')], [o.id + ':1', T('走完就結束', 'Card ends')]])}</div>`).join('') + (s.opts.length < 10 ? `<button type="button" class="fe-addstep" data-c="addopt">${T('＋ 加一個答案', '＋ Add an answer')}</button>` : ''))}
        ${inPar ? `<p class="muted small">${T('這個決策點在「同時做」裡面，所以每條都要接回後面。', 'Inside a parallel block every answer joins back.')}</p>` : ''}<p class="muted small">${T('退回到這裡或更前面，就要重選，後面做過的重來。', 'Going back here or earlier means choosing again.')}</p>
        ${collectionFields(s)}${hookGrp(s, row)}<button type="button" class="fe-addstep" data-add="hook">${T('＋ 加一條通知', '＋ Add a notification')}</button></div></aside>`;
    }
    // 誰做：人、AI、角色，或交給自動（呼叫 API、跑腳本）
    const canAuto = s => s.raw.action === 'custom' && s.raw.scope !== 'batch' && !s.guard;
    function autoFields(s) {
      const a = s.raw.auto, e = ext();
      if (!canAuto(s)) return '';
      const list = [...e.connections.map(c => ({ v: 'api:' + c.id, l: T('API ', 'API ') + c.name })), ...e.scripts.map(x => ({ v: 'script:' + x.id, l: T('腳本 ', 'Script ') + x.name + (x.online ? '' : T('（離線）', ' (offline)')) })), { v: 'trigger:', l: T('等外面觸發', 'Wait for an outside trigger') }], cur = a ? a.type + ':' + (a.conn || a.script || '') : '';
      if (cur && !list.some(z => z.v === cur)) list.push({ v: cur, l: autoName(a) });
      const sc = a?.type === 'script' && script(a.script);
      return field(T('或交給自動', 'Or run it automatically'), `<div class="fe-chips">${list.map(z => chip(cur === z.v, z.l, 'auto', z.v)).join('')}${e.canManage && opts.onConnectionTemplate ? `<button type="button" class="fe-chip" data-c="connection-template">${T('＋ 用範本建一條新的…', '+ Add from a template…')}</button>` : ''}</div>` + (e.connections.length || e.scripts.length || e.canManage ? '' : `<span class="muted small">${T('要呼叫 API 或跑腳本：還沒有可以用的。到專案設定 › 連線與腳本加一個。', 'To call an API or run a script: nothing yet. Add one in project settings › Connections and scripts.')}</span>`))
        + (a ? `<p class="muted small" data-nt>${a.type === 'trigger' ? T('走到這步時，平台給一個只能用一次的回報網址（在卡上，只有專案負責人看得到、可以複製）。外面的系統（CI、n8n…）打這個網址說成功或失敗，這一步就過關或找人決定；期限到了沒打進來也找人。', 'When the card gets here the platform makes a one-time report URL (on the card, only project leads can see and copy it). The outside system (CI, n8n…) calls it with success or failure; then the step passes or asks a person. If nothing comes before the time limit, it asks a person too.') : a.type === 'api' ? T('送出卡號、步驟名和狀態。網址和金鑰在專案設定，這裡看不到。', 'Sends the card id, step and status. URL and key stay in project settings.') : T(`在「${sc ? sc.launcherName : '？'}」跑，只能挑電腦主人先登記的腳本，不能在這裡打指令。`, `Runs on "${sc ? sc.launcherName : '?'}". Only scripts registered by its owner; no commands here.`)}${e.on || a.type === 'trigger' ? '' : ' ' + T('這個專案的「連線與腳本」還沒打開，走到這步會找人。', 'It is off in this project, so this step will ask a person.')}</p>`
          + (a.type === 'api' ? field(T('怎樣算成功', 'Success means'), seg(a.reply || 'status', 'areply', [['status', T('對方收到就算', 'They accept it')], ['callback', T('等對方回報結果', 'They report back')]])) : '')
          + (a.type === 'trigger' ? '' : field(T('失敗先重跑幾次', 'Retries'), seg(a.retry, 'aretry', [[0, T('不重跑', 'None')], [1, T('1 次', '1')], [3, T('3 次', '3')]]) + `<div class="muted small">${T('重跑最多等 10 分鐘。', 'A retry may take up to 10 minutes.')}</div>`))
          + field(T('最多等多久', 'Time limit'), seg(a.timeoutMin, 'atime', [...new Set([10, 60, 240, 1440, a.timeoutMin])].sort((x, y) => x - y).map(m => [m, m % 60 ? T(`${m} 分鐘`, `${m} min`) : T(`${m / 60} 小時`, `${m / 60} h`)])))
          + field(T('再失敗找誰決定', 'If it still fails, ask'), peopleOnly([a.fail || LEAD], 'afail')) : '');
    }
    // 只能看：誰做、開始前、做完要過（交什麼、誰同意、退回哪）、太久沒動、通知
    // 決策點的答案走去哪：直接接的步驟；空的答案寫跳過哪些
    function goText(s, o) {
      const to = steps().filter(x => edgesOf(x).some(e => e.id === s.id && e.opt === o.id)).map(stName), skip = root && !o.seq.length && !o.end ? s.opts.filter(x => x !== o).flatMap(x => flat(x.seq)).map(stName) : [];
      return (o.t || '？') + ' → ' + (to.length ? join(to) : T('結束', 'End')) + (o.end && to.length ? T('，走完就結束', ', then the card ends') : '') + (skip.length && to.length ? T(`（跳過${join(skip)}）`, ` (skips ${join(skip)})`) : '');
    }
    function peekHtml(s) {
      const list = entries(s), line = (icon, html) => `<div class="fe-r"><div class="sum">${icon}<span>${html}</span></div></div>`, row = e => line(I[ICON[e.k] || (['guard', 'back'].includes(e.k) ? 'lock' : 'info')], `<span data-nt>${entryHtml(s, e)}</span>`);
      const grp = (t, ks) => { const l = list.filter(e => ks.includes(e.k)); return l.length ? `<h4>${t}</h4>${l.map(row).join('')}` : ''; }, wait = depsIn(steps(), s);
      const batch = s.raw.scope === 'batch' || ['integrate', 'pushMain', 'migrate', 'deploy'].includes(s.raw.action);
      return `<aside class="fe-drawer peek" aria-label="${T('這一步的內容', 'Step details')}" data-drawer="${esc(s.id)}"><div class="dh">${s.opts ? `<span class="fe-dia">${I.fork}</span>` : `<span class="fe-no">${numOf(s)}</span>`}<b data-nt>${esc(stName(s))}</b><span class="grow"></span><button type="button" class="ic" data-c="close" title="${T('關掉', 'Close')}" aria-label="${T('關掉', 'Close')}">${I.x}</button></div><div class="db">
        ${line(I.user, `<span data-nt>${esc(s.opts ? decWho(s) : whoText(s)) + (s.opts || s.raw.auto || !s.who.length ? '' : T(' 做', ''))}</span>${s.opts || s.when === 'always' ? '' : ' · ' + WHEN[s.when]}`)}
        ${wait.length ? line(I.right, `<span data-nt>${esc(T(`等 ${join(waitNames(s))} 做完`, `After ${join(waitNames(s))}`))}</span>`) : ''}${batch ? line(I.info, T('一批一起上線', 'Released together')) : ''}
        ${s.raw.notes ? line(I.info, `<small class="muted">${T('步驟說明 · 人寫的，只當參考', 'Step notes · written by people, for reference only')}</small><br><span data-nt class="notes">${esc(s.raw.notes)}</span>`) : ''}
        ${s.opts ? `<h4>${T('答案', 'Answers')}</h4>${s.opts.map(o => line(I.right, `<span data-nt>${esc(goText(s, o))}</span>`)).join('')}` : ''}
        ${grp(T('看不懂的', 'Cannot read'), ['bad'])}${grp(T('開始前', 'Before it starts'), ['need', 'act'])}${grp(T('做完要過', 'To finish'), ['gate', 'give', 'review', 'check', 'ok', 'back', 'extra', 'guard'])}${grp(T('太久沒動', 'No activity'), ['late'])}${grp(T('通知', 'Notifications'), ['hook'])}
      </div></aside>`;
    }
    function drawerHtml(s) {
      if (s.opts) return decDrawer(s);
      const list = entries(s), row = e => (st.open === e.id && e.k !== 'extra' ? editorHtml(s, e) : `<div class="fe-r ${e.k}"><button type="button" class="sum" data-open="${esc(e.id)}"${e.k === 'extra' ? ' disabled' : ''}>${I[ICON[e.k] || (e.k === 'guard' || e.k === 'back' ? 'lock' : 'info')]}<span data-nt>${entryHtml(s, e)}</span></button></div>`);
      const grp = (t, ks) => { const l = list.filter(e => ks.includes(e.k)); return l.length ? `<h4>${t}</h4>${l.map(row).join('')}` : ''; };
      const MENU = [['check', T('檢查項目', 'Check item'), T('打一句話，人或 AI 看', 'One sentence, judged by a person or AI')], ...(gateSteps(s).length ? [['gate', T('要先符合', 'Must pass first'), T('別的步驟審查通過、自動做完成功才能標完成', 'Another step must pass review or run successfully')]] : []), ['give', T('要交的東西', 'Hand-in'), T('少了不能標完成', 'Required to finish')], ...(rs(s, 'ok').length ? [] : [['ok', T('要人同意', 'Approval'), T('同意才往下走，可設退回', 'Moves on only when approved')]]), ...(canReview(s) && !hasReview(s) ? [['review', T('要審查', 'Review'), T('標完成後要審過才算', 'Must pass review')]] : []), ['need', T('開始前要有', 'Needed first'), T('前面步驟交的東西', 'From earlier steps')], ...(rs(s, 'late').length ? [] : [['late', T('太久沒動就提醒', 'Reminder'), '']]), ['hook', T('通知', 'Notification'), T('開始、做完、退回或卡住時，通知人、群組或外部連線（webhook、API）', 'Tell people, the group or an outside connection (webhook, API)')]].filter(([k]) => !s.raw.auto || ['give', 'need', 'late', 'hook'].includes(k));
      const ask = rs(s, 'act').find(x => x.type === 'ask'), m = mates(s), who = st.open === 'who';
      const pair = root ? `${m.length ? T(`跟 ${join(m.map(stName))} 同時做`, `At the same time as ${join(m.map(stName))}`) : T('自己一格', 'On its own')} · ${T('改成跟誰同時做', 'change')} ›` : `${depsIn(steps(), s).length ? T(`等 ${join(waitNames(s))} 做完`, `After ${join(waitNames(s))}`) : T('不用等別步', 'Waits for nothing')} · ${T('改前置', 'change')} ›`;
      return `<aside class="fe-drawer" aria-label="${T('修改這一步', 'Edit this step')}" data-drawer="${esc(s.id)}">${headHtml(s, `<span class="fe-no">${numOf(s)}</span>`, T('這一步叫什麼', 'Step name'))}<div class="db">
        ${who ? `<div class="fe-r open" data-rule="who">${field(T('誰做', 'Who does it'), whoChips(s.raw.auto ? [] : s.who, 'who'))}${autoFields(s)}${field(T('什麼時候走', 'When it runs'), seg(s.when, 'when', Object.entries(WHEN)))}${field(T('給做的人或 AI 的說明（選填）', 'Notes for whoever does it (optional)'), `<textarea data-note rows="2" maxlength="300" placeholder="${T('做什麼、附什麼', 'What to do, what to attach')}">${esc(s.raw.notes || '')}</textarea>`)}<div class="fe-rf"><span></span><button type="button" class="btn small" data-c="done">${T('好了', 'Done')}</button></div></div>` : `<div class="fe-r"><button type="button" class="sum" data-open="who">${I.user}<span>${s.raw.auto ? `<b data-nt>${esc(autoName(s.raw.auto))}</b>` : s.who.length ? `<b data-nt>${esc(join(s.who.map(at)))}</b>${T(' 做', '')}` : T('選誰做', 'Pick who does it')}${root && loc(s).opt ? `${T(' · ', ' · ')}<span data-nt>${esc(T(`選「${loc(s).opt.t || '？'}」才走`, `only when “${loc(s).opt.t || '?'}”`))}</span>${s.when === 'always' ? '' : T('，', ', ') + WHEN[s.when]}` : `${T('，', ', ')}${WHEN[s.when]}${T(s.when === 'always' ? '都走' : '才走', '')}`}${s.raw.notes ? `<br><small class="muted" data-nt>${esc(s.raw.notes)}</small>` : ''}</span></button></div>`}
        ${st.open === 'pair' ? `<div class="fe-r open" data-rule="pair">${root ? field(T('跟誰同時做', 'At the same time as'), withChips(s)) + pathChips(s) : field(T('等哪幾步做完', 'Waits for'), depChips(s))}<div class="fe-rf"><span></span><button type="button" class="btn small" data-c="done">${T('好了', 'Done')}</button></div></div>` : `<button type="button" class="link fe-pair" data-open="pair"><span data-nt>${esc(pair)}</span></button>`}
        ${!s.raw.auto ? skillFields(s) : ''}${grp(T('看不懂的', 'Cannot read'), ['bad'])}${grp(T('開始前', 'Before it starts'), ['need', 'act'])}${grp(T('做完要過', 'To finish'), ['gate', 'give', 'review', 'check', 'ok', 'back', 'extra', 'guard'])}${grp(T('太久沒動', 'No activity'), ['late'])}${collectionFields(s)}${hookGrp(s, row)}
        ${add ? `<div class="fe-menu" role="menu">${MENU.map(([k, t, d]) => `<button type="button" role="menuitem" data-add="${k}">${t}${d ? `<small>${d}</small>` : ''}</button>`).join('')}</div>` : `<button type="button" class="fe-addstep" data-c="add">${T('＋ 加一條', '＋ Add a rule')}</button>`}
        ${s.raw.auto ? '' : `<details class="fe-adv"${ask ? ' open' : ''}><summary>${T('進階做法（選配，平常不用）', 'Advanced (optional)')}</summary><label><input type="checkbox" data-adv="ask"${ask ? ' checked' : ''}><span>${T('先問問題', 'Ask first')}<small>${T('做之前先問人，整理重點給人確認', 'Ask people before starting, then confirm the summary')}</small></span></label></details>`}${guardOff(s)}</div></aside>`;
    }

    // ---------- 組起來 ----------
    function toolbar() {
      const el = opts.toolbar; if (!el) return;
      el.innerHTML = `${edit && opts.onAi ? `<button type="button" class="btn small" data-ai aria-pressed="${st.side === 'ai'}">💬 ${T('跟 AI 討論', 'Discuss with AI')}</button>` : ''}<span class="fe-seg" role="tablist" aria-label="${T('流程的看法', 'View')}">${[['map', T('地圖', 'Map')], ['list', T('清單', 'List')], ['run', T('試跑', 'Try it')]].map(([k, l]) => `<button type="button" role="tab" data-tab="${k}" aria-selected="${st.tab === k}" aria-pressed="${st.tab === k}">${l}</button>`).join('')}</span>`;
      el.onclick = e => { const b = e.target.closest('button'); if (!b) return; if ('ai' in b.dataset) { settle(); st.side = st.side === 'ai' ? null : 'ai'; st.cur = st.open = null; closeSet(); if (st.side && st.tab === 'run') st.tab = 'map'; draw(); } else if (b.dataset.tab) { settle(); st.tab = b.dataset.tab; st.open = null; if (st.tab === 'run') { st.run = null; st.cur = null; st.side = null; } draw(); } };
    }
    const legend = () => `<div class="fe-legend"><span>${T('實線：往下走', 'Solid: moves on')}</span><span>${T('虛線：不同意退回（滑過看退回哪一步）', 'Dashed: goes back (hover to see where)')}</span>${edit && root ? `<span>${T('拖一格到另一格上：同時做；拖到左右邊：接在前面、後面；拖到答案上：放進那條', 'Drop on a step: same time; left or right: before or after; on an answer: onto that branch')}</span>` : ''}</div>`;
    const crossHtml = () => (root || peek ? '' : `<p class="fe-note warn" role="note">${T('這條的前後關係比較複雜，地圖只能看、不能拖。要改請到', 'The order here is complex, so the map is view only. Edit it in the ')}<button type="button" class="link" data-tolist>${T('清單', 'List')}</button>${T('。', '.')}</p>`);
    // 用講的排：AI 提的先用虛線格
    function previewHtml() {
      const p = st.preview, cur = new Map(steps().map(s => [s.name, JSON.stringify(linesOf(s, steps(), opts).map(l => l.text))])), list = p.steps;
      for (const [i, s] of list.entries()) { s._n = i + 1; const was = cur.get(s.name); s._prop = was && was === JSON.stringify(linesOf(s, list, opts).map(l => l.text)) ? 'same' : 'new'; }
      const gone = steps().filter(s => !list.some(x => x.name === s.name)).map(stName), n = list.filter(s => s._prop === 'new').length, g = treeOf(list);
      if (p.stepsSame) return `<div class="fe-prop"><span>${T('步驟沒有變。按「放進流程」套用下面這項，還要儲存才生效。', 'Steps are unchanged. Put it in, then save.')} <b data-pv-extra>${esc(p.extra)}</b></span><span class="grow"></span><button type="button" class="btn small primary" data-put="replace">${T('放進流程', 'Put it in')}</button><button type="button" class="btn small" data-put="no">${T('不要', 'Dismiss')}</button></div>`;
      return `<div class="fe-prop"><span class="fe-seg"><button type="button" data-pv="1" aria-pressed="${!p.hide}">${T('看 AI 提的', 'AI draft')}</button><button type="button" data-pv="0" aria-pressed="${!!p.hide}">${T('看現在的', 'Current')}</button></span><span>${T(`AI 提了 ${n} 步（虛線格）${gone.length ? `，會拿掉 ${gone.join('、')}` : ''}；按「放進流程」才變實格，還要儲存才生效。`, `${n} step(s) from AI (dashed)${gone.length ? `; removes ${gone.join(', ')}` : ''}. Put it in, then save.`)}${p.extra ? ` <b data-pv-extra>${esc(p.extra)}</b>` : ''}</span><span class="grow"></span><button type="button" class="btn small primary" data-put="replace">${T('放進流程', 'Put it in')}</button><button type="button" class="btn small" data-put="append">${T('接在後面', 'Add to the end')}</button><button type="button" class="btn small" data-put="no">${T('不要', 'Dismiss')}</button></div>` + (p.hide ? '' : mapHtml(new Set(), null, g, null, list));
    }
    function mainHtml() {
      if (!steps().length && edit && !(st.side === 'ai' && st.preview && !st.preview.hide)) return noticeHtml() + (st.side === 'ai' && st.preview ? previewHtml() : '') + emptyHtml();
      const h = edit ? health() : [], by = new Set(h.map(x => x.s.id)), head = noticeHtml() + hintHtml(h);
      if (st.tab === 'list') return head + listHtml(by);
      const pv = st.side === 'ai' && st.preview;
      return head + (pv ? previewHtml() : '') + (pv && !st.preview.hide && !st.preview.stepsSame ? '' : crossHtml() + mapHtml(by)) + legend();
    }
    const pvOn = () => st.side === 'ai' && st.preview && !st.preview.hide && !st.preview.stepsSame && st.tab === 'map';
    function drawEdges() { if (st.tab === 'map') pvOn() ? edges(host, st.preview.steps, treeOf(st.preview.steps)) : edges(); }
    let aiEl = null, setEl = null;
    const closeSet = () => { setEl?.remove(); setEl = null; };
    // 空流程：地圖中間放兩個起手
    const emptyHtml = () => `<div class="fe-empty"><b>${T('這條流程還沒有步驟', 'No steps yet')}</b><div>${opts.onAi ? `<button type="button" class="btn primary small" data-emptyai>💬 ${T('跟 AI 討論', 'Discuss with AI')}</button>` : ''}${opts.templates?.length ? `<select data-ui-sel data-tpl aria-label="${T('從範本開始', 'Start from a template')}"><option value="">${T('從範本開始', 'Start from a template')}</option>${opts.templates.map((t, i) => `<option value="${i}">${esc(t.name)}</option>`).join('')}</select>` : ''}<button type="button" class="btn small" data-ins="0">${T('＋ 加第一步', '＋ First step')}</button></div></div>`;
    function draw() {
      layout(); toolbar();
      if (st.tab === 'run' && !steps().length) st.tab = 'map';
      if (st.tab === 'run') { host.innerHTML = '<div class="fe"><div class="fe-run"></div></div>'; globalThis.AigileFlowRun?.mount(host.querySelector('.fe-run'), api); opts.afterDraw?.(host); return; }
      if (st.side === 'flow') st.cur = st.open = null;
      const s = edit || peek ? stepOf(st.cur) : null, side = s || (edit && st.side === 'ai') || (st.side === 'flow' && opts.onSettings), sx = host.querySelector('.fe-map')?.scrollLeft || 0;
      if (aiEl) aiEl.remove();
      host.innerHTML = `<div class="fe"><div class="fe-two${st.tab === 'map' ? ' m' : ''}${side ? '' : ' solo'}"><section class="fe-main">${mainHtml()}</section>${s ? (edit ? drawerHtml(s) : peekHtml(s)) : side ? `<aside class="fe-drawer ${st.side === 'flow' ? 'fe-setbox' : 'fe-ai'}"></aside>` : ''}</div></div>`;
      if (!s && st.side === 'flow' && side) { if (!setEl) { setEl = document.createElement('div'); opts.onSettings(setEl); } host.querySelector('.fe-setbox').append(setEl); } else if (st.side !== 'flow') closeSet();
      if (side && !s && st.side === 'ai') { if (!aiEl) { aiEl = document.createElement('div'); opts.onAi(board, aiEl); } host.querySelector('.fe-ai').append(aiEl); } else if (aiEl && st.side !== 'ai') { aiEl.dispatchEvent(new Event('fe-close')); aiEl = null; }
      drawEdges();
      const map = host.querySelector('.fe-map'); if (map) { map.scrollLeft = sx; const n = map.querySelector('.fe-node.on'); if (n) { const a = n.getBoundingClientRect(), b = map.getBoundingClientRect(); if (a.right > b.right - 10) map.scrollLeft += a.right - b.right + 30; else if (a.left < b.left + 10) map.scrollLeft -= b.left - a.left + 30; } where(); }
      opts.afterDraw?.(host);
    }
    function refresh() { layout(); const m = host.querySelector('.fe-main'), sx = host.querySelector('.fe-map')?.scrollLeft || 0; if (!m) return; m.innerHTML = mainHtml(); drawEdges(); const map = host.querySelector('.fe-map'); if (map) map.scrollLeft = sx; opts.afterDraw?.(host); }
    function openRule(sid, rid) { if (st.side === 'flow') st.side = null; const keep = new Set([rid]); if (rid && fresh.has(sid)) keep.add(sid); settle(st.cur === sid ? keep : new Set([rid])); st.cur = sid; st.open = rid || null; add = false; draw(); }
    function startNew(n) { if (st.side === 'flow') st.side = null; fresh.add(n.id); fresh.add('who'); st.cur = n.id; st.open = n.opts ? null : 'who'; add = false; changed(); draw(); host.querySelector('[data-name]')?.focus(); }
    const mk = () => { const raw = opts.newRaw(); return newStep(raw); };
    const makeDec = n => Object.assign(n, { opts: [newOpt(T('會', 'Yes')), newOpt(T('不會', 'No'))], suggest: null, mode: 'human', aiSel: null, decRules: null });
    const toast = t => opts.toast?.(t);
    function putWith(n, t) { const l = loc(t); if (l.par && l.seq.length === 1) l.par.par.push([n]); else l.seq.splice(l.seq.indexOf(t), 1, { par: [[t], [n]] }); }
    const hadEnd = s => flat([s]).some(x => x.opts?.some(o => o.end));
    function dropAt(src, dst, how) {
      if (src.id === dst.id || !root) return;
      if (flat([src]).includes(dst)) return toast(T('不能放進自己的答案裡', 'It cannot go inside itself'));
      if (how === 'with' && (dst.opts || src.opts)) return toast(T('決策點不能跟別的步驟同時做，放到它的答案或左右', 'A decision cannot run in parallel; use its left, right or an answer'));
      const end = hadEnd(src); take(src);
      if (how === 'with') putWith(src, dst); else { const q = loc(dst).seq; q.splice(q.indexOf(dst) + (how === 'after' ? 1 : 0), 0, src); }
      commit();
      if (end && loc(src)?.inPar) toast(T('同時做裡面不能「走完就結束」，已改成接回後面', 'Inside a parallel block every answer joins back'));
    }
    function dropIn(src, dec, oid) { const o = dec?.opts.find(x => x.id === oid); if (!o || !root) return; if (flat([src]).includes(dec)) return toast(T('不能放進自己的答案裡', 'It cannot go inside itself')); take(src); o.seq.unshift(src); commit(); }
    function insertAt(where2) { // 「第幾串:第幾個」；排不成樹時 x:第幾個
      settle(); const n = mk(), [q, k] = String(where2).split(':'), at2 = Number(k) || 0;
      if (root && q !== 'x') { (L.seqs[Number(q)] || root).splice(at2, 0, n); commit(); } else { const prev = steps()[at2 - 1]; n.raw = { ...n.raw, dependsOn: prev && !prev.opts ? [prev.id] : [] }; flow.steps.splice(at2, 0, n); }
      startNew(n);
    }
    function removeStep(s) {
      const gone = new Set(flat([s]).map(x => x.id));
      if (root) { take(s); commit(); } else {
        const d = edgesOf(s);
        flow.steps = steps().filter(x => x !== s);
        for (const x of flow.steps) if (edgesOf(x).some(e => e.id === s.id)) x.raw = withEdges(x.raw, [...new Map(edgesOf(x).flatMap(e => (e.id === s.id ? d : [e])).map(e => [e.id + '/' + (e.opt || ''), e])).values()]);
        changed();
      }
      for (const x of steps()) if (x.back && gone.has(x.back.to)) x.back = { ...x.back, to: 'prev' };
    }
    const entryOf = s => entries(s).find(e => e.id === st.open);
    const ruleOf = s => s.rules.find(x => x.id === st.open);
    const toggle = (list, v) => { const k = keyOf(v); return list.some(w => keyOf(w) === k) ? list.filter(w => keyOf(w) !== k) : [...list, v]; };
    const setBack = (s, d) => { s.back = { id: uid(), to: 'prev', max: null, escalate: null, ...s.back, ...d, _name: undefined }; s.back._name = nameIn(steps(), s.back.to); };
    const ACT = {
      add() { add = true; }, close() { settle(); st.cur = st.open = null; }, done() { settle(); st.open = null; }, more(s, x, v) { more.add(v); },
      rm(s, x) { const e = entryOf(s); if (e.k === 'hook') s.raw = { ...s.raw, hooks: hooks(s).filter(h => h.id !== e.h.id) }; else if (e.k === 'review') { const { review, ...r } = s.raw; s.raw = r; } else if (e.k === 'back') s.back = null; else { s.rules = s.rules.filter(y => y !== x); if (e.k === 'ok' && !rs(s, 'ok').length) s.back = null; } st.open = null; },
      mv(s, x, v) { const q = loc(s).seq, i = q.indexOf(s), j = i + Number(v); [q[i], q[j]] = [q[j], q[i]]; commit(); },
      addopt(s) { s.opts.push(newOpt()); fresh.add(s.id); commit(); }, rmopt(s, x, v) { s.opts = s.opts.filter(o => o.id !== v); commit(); for (const y of steps()) if (y.back && y.back.to !== 'prev' && !stepOf(y.back.to)) y.back = { ...y.back, to: 'prev' }; },
      end(s, x, v) { const [o, e] = v.split(':'); s.opts.find(y => y.id === o).end = !!e; commit(); }, sug(s, x, v) { s.suggest = v ? refOf(v) : null; }, dmode(s, x, v) { s.mode = v; if (v !== 'suggest') s.suggest = null; if (v !== 'ai') s.aiSel = null; if (v === 'rules' && !s.decRules) s.decRules = { items: [newRule(s)], fallback: { kind: 'human' } }; }, aiwho(s, x, v) { s.aiSel = { who: refOf(v), waitMin: s.aiSel?.waitMin || s.aiWait || 10 }; }, aiwait(s, x, v) { if (s.aiSel) s.aiSel = { ...s.aiSel, waitMin: Number(v) }; else s.aiWait = Number(v); },
      radd(s) { if (!s.decRules) s.decRules = { items: [], fallback: { kind: 'human' } }; if (s.decRules.items.length < 10) s.decRules.items.push(newRule(s)); },
      rrm(s, x, v) { const i = Number(v); if (s.decRules?.items.length > 1) s.decRules.items.splice(i, 1); },
      rmv(s, x, v) { const [i, d] = v.split(':').map(Number), q = s.decRules?.items; if (q && q[i + d]) [q[i], q[i + d]] = [q[i + d], q[i]]; },
      fbkind(s, x, v) { if (!s.decRules) s.decRules = { items: [newRule(s)], fallback: { kind: 'human' } }; s.decRules.fallback = v === 'option' ? { kind: 'option', optionId: s.opts[0]?.id || '' } : { kind: 'human' }; },
      into(s, x, v) { const [d, o] = v.split('/'), dec = d && stepOf(d), opt = dec?.opts.find(y => y.id === o); if (opt && loc(s).opt === opt) return; take(s); if (opt) opt.seq.push(s); else { const top = root.findIndex(y => y.opts); root.splice(top < 0 ? root.length : top, 0, s); } commit(); },
      auto(s, x, v) { const i = v.indexOf(':'), type = v.slice(0, i), id = v.slice(i + 1), a = s.raw.auto; s.raw = { ...s.raw, auto: { type, ...(type === 'api' ? { conn: id, reply: a?.reply || 'status' } : type === 'trigger' ? {} : { script: id }), retry: type === 'trigger' ? 0 : a?.retry ?? 1, timeoutMin: a?.timeoutMin || 60, fail: a?.fail || LEAD } }; },
      areply(s, x, v) { s.raw = { ...s.raw, auto: { ...s.raw.auto, reply: v } }; }, aretry(s, x, v) { s.raw = { ...s.raw, auto: { ...s.raw.auto, retry: Number(v) } }; }, atime(s, x, v) { s.raw = { ...s.raw, auto: { ...s.raw.auto, timeoutMin: Number(v) } }; }, afail(s, x, v) { s.raw = { ...s.raw, auto: { ...s.raw.auto, fail: refOf(v) } }; },
      hev(s, x, v) { s.raw = { ...s.raw, hooks: hooks(s).map(h => (h.id === st.open ? { ...h, ev: v } : h)) }; }, hto(s, x, v) { s.raw = { ...s.raw, hooks: hooks(s).map(h => (h.id === st.open ? { ...h, to: refOf(v) } : h)) }; },
      with(s, x, v) { dropAt(s, stepOf(v), 'with'); }, alone(s) { const l = loc(s); if (l.par) { const q = L.seqs.find(y => y.includes(l.par)); take(s); q.splice(q.indexOf(l.par) + 1, 0, s); commit(); } },
      dep(s, x, v) { const d = depsIn(steps(), s); s.raw = { ...s.raw, dependsOn: d.includes(v) ? d.filter(y => y !== v) : [...d, v] }; const dec = stepOf(v); if (dec?.opts && !d.includes(v)) s.raw = { ...s.raw, via: { ...s.raw.via, [v]: dec.opts.map(o => o.id) } }; else if (s.raw.via?.[v]) { const { [v]: gone, ...rest } = s.raw.via, { via, ...r } = s.raw; s.raw = Object.keys(rest).length ? { ...r, via: rest } : r; } },
      who(s, x, v) { if (s.raw.auto) { const { auto, ...r } = s.raw; s.raw = r; s.who = [refOf(v)]; } else s.who = toggle(s.who, refOf(v)); }, when(s, x, v) { s.when = v; }, bt(s, x, v) { x.items = x.items.includes(v) ? x.items.filter(t => t !== v) : [...x.items, v]; },
      judge(s, x, v) { const h = judgeFor(s, x).human; x.judge = v === 'auto' ? null : { mode: v, ...(['human', 'aiThenHuman'].includes(v) ? { human: h?.length ? h : [LEAD] } : {}), ...(v.startsWith('ai') && x.judge?.ai ? { ai: x.judge.ai } : {}) }; },
      by(s, x, v) { x.judge = { ...x.judge, human: [refOf(v)] }; },
      okw(s, x, v) { x.who = toggle(x.who, refOf(v)); if (x.mode === 'count' && x.count > x.who.length && !x.who.some(w => w.kind === 'role')) { x.mode = 'all'; delete x.count; } if (x.who.length === 1 && x.who[0].kind !== 'role') x.mode = 'any'; else if (x.who.length === 2 && x.mode === 'any' && !x.who.some(w => w.kind === 'role')) x.mode = 'all'; },
      mode(s, x, v) { x.mode = v; if (v !== 'count') delete x.count; }, back(s, x, v) { setBack(s, { to: v }); }, max(s, x, v) { setBack(s, { max: Number(v) || null, ...(Number(v) && !s.back?.escalate ? { escalate: LEAD } : Number(v) ? {} : { escalate: null }) }); }, over(s, x, v) { setBack(s, { escalate: refOf(v) }); },
      actw(s, x, v) { const k = x.type === 'ask' ? 'who' : 'confirm'; x[k] = toggle(x[k], refOf(v)); if (k === 'who') x.mode = x.who.length > 1 ? (x.mode === 'any' ? 'all' : x.mode) : 'any'; }, rounds(s, x, v) { if (Number(v)) x.maxRounds = Number(v); else delete x.maxRounds; }, noans(s, x, v) { x.noAnswer = v; },
      gs(s, x, v) { x.step = v; const t = stepOf(v); x.fact = t && hasReview(t) && (x.fact === 'review' || !t.raw.auto) ? 'review' : 'auto'; }, gf(s, x, v) { x.fact = v; },
      d(s, x, v) { x.hours = Number(v); }, lw(s, x, v) { x.notify = refOf(v); }, d2(s, x, v) { x.then = { ...x.then, hours: Number(v) }; }, lw2(s, x, v) { x.then = { ...x.then, who: refOf(v) }; }, add2(s, x) { x.then = { hours: 24, who: LEAD }; }, rm2(s, x) { x.then = null; },
      rvw(s, x, v) { s.raw = { ...s.raw, review: { ...s.raw.review, who: v, ...(v === 'ai' ? { needHuman: false } : {}) } }; }, rvn(s, x, v) { s.raw = { ...s.raw, review: { ...s.raw.review, need: Number(v), ...(Number(v) === 1 ? { needHuman: false } : {}) } }; }, rvd(s, x, v) { s.raw = { ...s.raw, review: { ...s.raw.review, differ: v } }; }, rvs(s, x, v) { s.raw = { ...s.raw, review: { ...s.raw.review, skipWhen: v } }; },
      'rv-roles'(s, x, v) { const r = s.raw.review, l = r.roles || []; s.raw = { ...s.raw, review: { ...r, roles: l.includes(v) ? l.filter(y => y !== v) : [...l, v] } }; }, 'rv-members'(s, x, v) { const r = s.raw.review, l = r.members || []; s.raw = { ...s.raw, review: { ...r, members: l.includes(v) ? l.filter(y => y !== v) : [...l, v] } }; },
      gd(s, x, v) { const id = refOf(v).id, a = s.raw.approval, l = a.eligibleIds || []; s.raw = { ...s.raw, approval: { ...a, eligibleIds: l.includes(id) ? l.filter(y => y !== id) : [...l, id] } }; s.guard = opts.guard(s.raw); }, gdn(s, x, v) { s.raw = { ...s.raw, approval: { ...s.raw.approval, count: Number(v) } }; s.guard = opts.guard(s.raw); },
      fix(s, x, v) { const f = problemOf(s, x).fixes[Number(v)], l = { ...x.line }; if (f.text !== undefined) { l.text = f.text; delete l.refs; delete l.as; delete l.judge; } if (f.as) l.as = f.as; if (f.judge) l.judge = f.judge; reread(s, x, l); },
    };
    // 看不懂的那條改好：整步重讀一次
    function reread(s, x, l) { x.line = l; readLines(s, linesOf(s, steps(), opts), opts, stepNames(steps())); st.open = s.rules.find(r => r.id === l.id)?.id || null; }

    host.onclick = async e => {
      const b = e.target.closest('button, [data-id]'); if (!b || !host.contains(b)) return;
      if (aiEl?.contains(e.target) || setEl?.contains(e.target)) return;
      const d = b.dataset;
      if ('emptyai' in d) return board.side('ai', true);
      if (b.closest('.fe-run')) return;
      if ('tolist' in d) { st.tab = 'list'; return draw(); }
      if (d.scr) { const m = host.querySelector('.fe-map'); m.scrollBy({ left: Number(d.scr) * m.clientWidth * .7, behavior: 'smooth' }); return; }
      if ('fit' in d) { st.fit = !st.fit; return refresh(); }
      if (d.pv) { st.preview.hide = d.pv === '0'; return refresh(); }
      if (d.put) return putIn(d.put);
      if (!edit) {
        const id = d.c === 'close' ? null : peek && b.closest('.fe-node, .fe-pill') ? d.dec || d.id : undefined;
        if (id !== undefined) { st.cur = id; draw(); }
        return;
      }
      if (d.plus) {
        if (!root) return; settle();
        const t = stepOf(b.closest('.fe-node').dataset.id), k = d.plus;
        if (k === 'opt') { t.opts.push(newOpt()); fresh.add(t.id); commit(); st.cur = t.id; st.open = null; if (st.side === 'flow') st.side = null; draw(); return [...host.querySelectorAll('[data-ot]')].at(-1)?.focus(); }
        const n = mk(); if (k === 'dec') makeDec(n);
        if (k === 'with') putWith(n, t); else { const q = loc(t).seq; q.splice(q.indexOf(t) + 1, 0, n); }
        commit(); return startNew(n);
      }
      if (d.dec && b.matches('.fe-pill')) return openRule(d.dec, null);
      if (d.ins !== undefined) return insertAt(d.ins);
      if (d.go) return openRule(d.go, d.rid || null);
      const s = stepOf(st.cur);
      if (b.closest('.fe-drawer') && s) {
        if (d.skillRemove) return changeSkills(s, (s.skills || []).filter(ref => ref.name !== d.skillRemove));
        if (d.open) return openRule(s.id, d.open);
        if (d.add) {
          settle(); add = false; const k = d.add;
          if (k === 'hook') { const h = { id: 'h' + Math.random().toString(36).slice(2, 9), ev: 'done', to: null }; s.raw = { ...s.raw, hooks: [...hooks(s), h] }; fresh.add(h.id); st.open = h.id; }
          else if (k === 'review') { s.raw = { ...s.raw, review: { skipWhen: 'never', who: 'any', need: 1, needHuman: false, differ: 'any' } }; st.open = 'review'; }
          else { const g0 = k === 'gate' ? gateSteps(s)[0] : null; const x = { id: uid(), k, ...({ gate: { step: g0?.id || '', fact: g0 && hasReview(g0) ? 'review' : 'auto' }, check: { t: '', judge: null }, give: { t: '' }, need: { items: [] }, ok: { who: [], mode: 'any' }, late: { hours: 72, notify: s.who[0] || LEAD, then: null } }[k]) }; s.rules.push(x); fresh.add(x.id); st.open = x.id; if (k === 'ok' && !s.back) setBack(s, { to: directDeps(steps(), s).find(z => !stepOf(z)?.opts) || s.id, max: 2, escalate: LEAD }); }
          changed(); draw(); return host.querySelector('.fe-r.open input, .fe-r.open button')?.focus();
        }
        if (!d.c || b.disabled) return;
        if (d.c === 'guard') return opts.onGuard?.(s, () => { changed(); draw(); });
        if (d.c === 'connection-template') {
          try { await opts.onConnectionTemplate(s, id => { ACT.auto(s, null, 'api:' + id); changed(); draw(); }); }
          catch (error) { opts.toast?.(error.message); }
          return;
        }
        if (d.c === 'addin') { settle(); const n = mk(); s.opts.find(o => o.id === d.v).seq.push(n); commit(); return startNew(n); }
        if (d.c === 'rmopt') { const o = s.opts.find(y => y.id === d.v); if (flat(o.seq).length && opts.canDelete && !await opts.canDelete({ name: T(`答案「${o.t || '？'}」和裡面 ${flat(o.seq).length} 步`, `answer “${o.t || '?'}” and its ${flat(o.seq).length} steps`) })) return; }
        if (d.c === 'del') { const inside = s.opts ? flat([s]).length - 1 : 0; if (opts.canDelete && !await opts.canDelete(inside ? { name: T(`${stName(s)}（裡面 ${inside} 步會一起刪掉）`, `${stName(s)} (and the ${inside} steps inside)`) } : s)) return; removeStep(s); st.cur = st.open = null; settle(); return draw(); }
        ACT[d.c]?.(s, ruleOf(s), d.v);
        if (!['add', 'close', 'done', 'more'].includes(d.c)) { layout(); changed(); }
        const y = host.querySelector('.fe-drawer').scrollTop; draw(); const nd = host.querySelector('.fe-drawer'); if (nd) { nd.scrollTop = y; nd.querySelector(`[data-c="${CSS.escape(d.c)}"][data-v="${CSS.escape(d.v || '')}"]`)?.focus({ preventScroll: true }); }
        return;
      }
      if (d.id && !pvOn()) openRule(d.id, null);
    };
    host.oninput = e => {
      const s = stepOf(st.cur), el = e.target; if (!s || !el.closest('.fe-drawer')) return;
      if ('skillSearch' in el.dataset) {
        const q = el.value.trim().toLowerCase();
        for (const option of el.closest('.fe-skills').querySelectorAll('[data-skill-match]')) option.hidden = !option.dataset.skillMatch.includes(q);
      } else if ('name' in el.dataset) { s.name = el.value.trim(); refresh(); changed(); }
      else if ('ot' in el.dataset) { s.opts.find(o => o.id === el.dataset.ot).t = el.value.trim(); refresh(); changed(); }
      else if ('t' in el.dataset) { ruleOf(s).t = el.value; refresh(); changed(); }
      else if ('note' in el.dataset) { const v = el.value.trim(), { notes, ...r } = s.raw; s.raw = v ? { ...r, notes: v } : r; changed(); }
      else if ('collectionTitle' in el.dataset && flow.collection) { flow.collection.title = el.value; changed(); }
      else if ('raw' in el.dataset) { const x = ruleOf(s); x.line = { ...x.line, text: el.value }; changed(); }
    };
    host.onchange = e => {
      if ('tpl' in e.target.dataset) { const t = opts.templates?.[e.target.value]; if (!t) return; flow.steps = t.make(); st.side = null; changed(); return draw(); }
      const s = stepOf(st.cur), el = e.target; if (!s || !el.closest('.fe-drawer')) return;
      if (el.dataset.skillToggle) {
        st.skillPicker = s.id;
        const refs = (s.skills || []).filter(ref => ref.name !== el.dataset.skillToggle);
        if (el.checked) refs.push({ name: el.dataset.skillToggle, version: null });
        return changeSkills(s, refs);
      }
      if (el.dataset.skillVersion) return changeSkills(s, s.skills.map(ref => ref.name === el.dataset.skillVersion ? { ...ref, version: Number(el.value) || null } : ref));
      if (el.dataset.batch && flow.collection) {
        const config = flow.collection, start = { ...config.start };
        const key = el.dataset.batch, schedule = { ...start.schedule };
        if (key === 'count') { if (el.checked) start.count = 10; else delete start.count; }
        if (key === 'limit') start.count = Math.max(1, Math.min(500, Math.floor(Number(el.value)) || 1));
        if (key === 'schedule') { if (el.checked) start.schedule = { period: 'daily', time: '14:00' }; else delete start.schedule; }
        if (key === 'period') start.schedule = { ...schedule, period: el.value, days: el.value === 'weekly' ? schedule.days || [2, 4] : undefined };
        if (key === 'time') start.schedule = { ...schedule, time: el.value || '14:00' };
        if (key === 'day') {
          const days = new Set(schedule.days);
          if (el.checked) days.add(Number(el.value)); else if (days.size > 1) days.delete(Number(el.value));
          start.schedule = { ...schedule, days: [...days].sort() };
        }
        if (key === 'manual') { if (el.checked) start.manual = 'lead'; else delete start.manual; }
        if (key === 'who') start.manual = el.value;
        if (key === 'urgent') {
          if (el.checked) config.urgent = { flowId: opts.emergencyFlows?.()[0]?.id || '', who: 'lead' };
          else delete config.urgent;
        }
        if (key === 'flow') config.urgent = { ...config.urgent, flowId: el.value };
        if (key === 'permission') config.urgent = { ...config.urgent, who: el.value };
        if (Object.keys(start).length) config.start = start; else delete config.start;
        changed(); draw();
      }
      else if (el.dataset.collection) {
        const key = el.dataset.collection;
        if (key === 'point') flow.collection = el.checked ? { late: 'keep', verify: 'none', ...flow.collection, stepId: s.id } : null;
        else if (flow.collection) flow.collection[key] = el.value;
        changed();
        draw();
      }
      else if (el.dataset.adv) { if (el.checked) { const x = { id: uid(), k: 'act', type: 'ask', who: [], mode: 'any', restate: true, noAnswer: 'wait' }; s.rules.push(x); fresh.add(x.id); st.open = x.id; } else s.rules = s.rules.filter(x => !(x.k === 'act' && x.type === 'ask')); changed(); draw(); }
      else if ('rvh' in el.dataset) { s.raw = { ...s.raw, review: { ...s.raw.review, needHuman: el.checked } }; changed(); draw(); }
      else if ('rc' in el.dataset && s.decRules) {
        const rc = el.dataset.rc, i = Number(el.dataset.ri), r = s.decRules.items[i];
        if (rc === 'fbopt') s.decRules.fallback = { kind: 'option', optionId: el.value };
        else if (r) {
          if (rc === 'opt') r.optionId = el.value;
          else if (rc === 'op') r.when.op = el.value;
          else if (rc === 'kind') r.when.kind = el.value;
          else if (rc === 'item') r.when.itemKey = el.value;
          else if (rc === 'val') r.when.value = el.value;
          else if (rc === 'step') {
            r.when.stepId = el.value;
            if (r.when.field === 'prevDecision') r.when.value = stepOf(el.value)?.opts?.[0]?.id || '';
          } else if (rc === 'field') {
            const f = el.value;
            if (f === 'cardType') r.when = { field: f, op: 'is', value: '工作' };
            else if (f === 'ownerRole') r.when = { field: f, op: 'is', value: opts.roles?.[0]?.id || 'PG' };
            else if (f === 'attachments') r.when = { field: f, op: 'has', kind: 'any' };
            else if (f === 'stepHandin') r.when = { field: f, op: 'has', stepId: steps().find(x => x.id !== s.id && !x.opts)?.id || '', itemKey: 'sha' };
            else if (f === 'prevDecision') { const t = steps().find(x => x.id !== s.id && x.opts); r.when = { field: f, op: 'is', stepId: t?.id || '', value: t?.opts?.[0]?.id || '' }; }
          }
        }
        changed(); draw();
      }
      else if ('raw' in el.dataset) { const x = ruleOf(s); if (x) { reread(s, x, { ...x.line, text: el.value.trim() || x.line.text }); changed(); draw(); } }
    };
    host.onkeydown = e => {
      if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.fe-node') && st.tab !== 'run') { e.preventDefault(); if (edit && !pvOn()) openRule(e.target.dataset.id, null); else if (peek) { st.cur = e.target.dataset.id; draw(); } return; }
      if (!e.target.closest?.('.fe-drawer') || aiEl?.contains(e.target)) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); settle(); st.open = null; add = false; draw(); }
      else if (e.key === 'Enter' && !e.isComposing && e.target.matches('[data-t]')) { e.preventDefault(); settle(); st.open = null; draw(); }
    };
    // ---------- 拖曳：只認步驟 ----------
    const Z = 'application/x-aigile-step', clear = () => host.querySelectorAll('.before, .after, .with, .nope, .over').forEach(x => x.classList.remove('before', 'after', 'with', 'nope', 'over'));
    const dropOn = e => e.target.closest?.('.fe-card, .fe-node, .fe-pill') || e.target.closest?.('.fe-br')?.querySelector(':scope > .fe-pill'); // 答案那一排的空白也算放進那條
    const zone = (a, e) => { const r = a.getBoundingClientRect(), v = a.matches('.fe-node') ? (e.clientX - r.left) / r.width : (e.clientY - r.top) / r.height; return v < .25 ? 'before' : v > .75 ? 'after' : 'with'; };
    host.ondragstart = e => { const a = e.target; if (!a.matches?.('.fe-card, .fe-node') || !root) return; dragId = a.dataset.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData(Z, dragId); };
    host.ondragover = e => { if (!dragId || ![...e.dataTransfer.types].includes(Z)) return; const a = dropOn(e); clear(); if (!a) return; e.preventDefault(); if (a.matches('.fe-pill')) return a.classList.add('over'); if (a.dataset.id !== dragId) { const z = zone(a, e), dec = z === 'with' && (stepOf(a.dataset.id)?.opts || stepOf(dragId)?.opts); a.classList.add(dec ? 'nope' : z); } };
    host.ondragend = () => { dragId = null; clear(); };
    host.ondrop = e => { const id = e.dataTransfer.getData(Z), a = dropOn(e); clear(); dragId = null; const src = id && stepOf(id); if (!src || !a || !root) return; e.preventDefault(); if (a.matches('.fe-pill')) dropIn(src, stepOf(a.dataset.dec), a.dataset.o); else { const dst = stepOf(a.dataset.id); if (!dst) return; dropAt(src, dst, zone(a, e)); } draw(); };
    host.onmousemove = e => { const t = e.target.closest?.('path.hit'), tip = host.querySelector('.fe-tip'); if (!tip) return; tip.hidden = !t; if (t) { const r = tip.parentElement.getBoundingClientRect(); tip.textContent = t.dataset.tip; tip.style.left = Math.min(e.clientX - r.left + 10, r.width - 190) + 'px'; tip.style.top = e.clientY - r.top - 36 + 'px'; } };
    host.addEventListener('scroll', e => { if (e.target.matches?.('.fe-map')) where(); }, true);
    const onSize = () => { if (!host.isConnected) return removeEventListener('resize', onSize); if (st.tab === 'run') globalThis.AigileFlowRun?.edges?.(host, api); else drawEdges(); };
    addEventListener('resize', onSize);

    // ---------- 用講的排 ----------
    function putIn(how) {
      const p = st.preview; if (!p) return;
      if (how !== 'no') {
        const add2 = p.steps; for (const s of add2) { delete s._prop; delete s._n; }
        if (p.stepsSame) { /**/ } else if (how === 'append' && steps().length) { const ends = steps().filter(s => !steps().some(x => depsIn(steps(), x).includes(s.id))).map(s => s.id); for (const s of add2) if (!depsIn(add2, s).length) s.raw = { ...s.raw, dependsOn: ends }; flow.steps = [...steps(), ...add2]; } else flow.steps = add2;
        flow.notice = p.note || ''; p.done?.(); changed();
      } else p.no?.();
      st.preview = null; st.cur = st.open = null; draw();
    }
    const board = { steps: () => steps(), state: st, redraw: draw, close() { st.side = null; draw(); }, side(v, keepOpen) { settle(); st.side = v && (keepOpen || st.side !== v) ? v : null; if (st.side) { st.cur = st.open = null; if (st.tab === 'run') st.tab = 'map'; } draw(); }, preview(p) { st.preview = p; if (p && st.tab === 'run') st.tab = 'map'; refresh(); } };
    // 儲存前：缺的擋下來，帶到那一條；沒事回 true
    function beforeSave() {
      settle();
      if (!steps().length) { st.tab = 'map'; draw(); return T('這條流程還沒有步驟', 'This workflow has no steps'); }
      const errs = health(true).filter(x => x.err), e = errs[0]; if (!e) return true;
      if (st.tab === 'run') st.tab = 'map';
      st.side = null; st.cur = e.s.id; st.open = e.rid || null; add = false; draw();
      host.querySelector('.fe-drawer .fe-r.open, .fe-drawer')?.scrollIntoView({ block: 'nearest' });
      (st.open ? host.querySelector('.fe-r.open input, .fe-r.open button') : host.querySelector('[data-name]'))?.focus({ preventScroll: true });
      return T(`還有 ${errs.length} 處要先改才能存，已打開第一處`, `Fix ${errs.length} thing${errs.length > 1 ? 's' : ''} before saving; the first one is open`); // 哪裡不對在黃框與那一條講，這裡不再講一次
    }
    const api = { opts, flow, st, T, en, esc, at, same, stepOf, steps, stName, rs, okText, backText, join, edges, mapHtml: (run, pick) => mapHtml(new Set(), run, root, pick), layout: () => layout(), compiled: () => compiled(steps(), opts), judgeFor, backName, I, WHEN, anc, fit, where, draw, hooks, toName, decWho, whoText, autoName, EV };
    draw();
    return { draw, flow, beforeSave, board, health };
  }

  globalThis.AigileFlowEdit = { mount, plain, fromServer, toServer, linesOf, treeOf, edgesOf, compiled, newStep };
})();
