// 流程試跑：不存檔、不動卡片。走法照 flow-rules.js（跟伺服器同一份）：退回到哪、上限、審核單；看板一句話照 566
(() => {
  const COLS = [['待處理', 'To do'], ['進行中', 'In progress'], ['卡住', 'Blocked'], ['等確認', 'Waiting'], ['已完成', 'Done']];
  const R = () => globalThis.AigileFlowRules;

  function mount(host, A) {
    const { opts, st, T, esc, at, stepOf, join } = A, flow = A.compiled(), by = new Map(flow.steps.map(s => [s.id, s]));
    const people = opts.people || [], humans = people.filter(p => p.kind === 'human');
    // 同一個人：專案負責人、只有一個人的角色都算成那個人
    const canon = w => {
      if (!w || w.kind === 'lead') { const l = humans.find(p => p.lead) || humans[0]; return l ? 'person:' + l.id : 'lead:'; }
      if (w.kind === 'role') { const hs = humans.filter(p => (p.roles || []).includes(w.id)); return hs.length === 1 ? 'person:' + hs[0].id : 'role:' + w.id; }
      return w.kind + ':' + (w.id || '');
    };
    const can = (w, me) => canon(w) === me || (w?.kind === 'role' && humans.some(p => 'person:' + p.id === me && (p.roles || []).includes(w.id)));
    const isDec = s => s.kind === 'decision', optsOf = s => s.decision?.options || [], labelOf = (s, id) => optsOf(s).find(o => o.id === id)?.label || '？', hooks = s => A.hooks(stepOf(s.id)), autoOf = s => stepOf(s.id).raw.auto || null;
    const used = new Set(flow.steps.flatMap(s => isDec(s) ? s.decision.who : [...s.assignees, ...s.conditions.pass.flatMap(c => [...(c.who || []), ...(c.judge?.human || [])]), ...(s.conditions.back?.escalate ? [s.conditions.back.escalate] : [])]).map(canon));
    const eyes = [...humans.filter(p => p.lead || used.has('person:' + p.id)), ...humans].filter((p, i, a) => a.indexOf(p) === i).slice(0, 6);
    const newRun = (o = {}) => { st.run = { me: 'person:' + (eyes[0]?.id || ''), size: 'major', db: false, ai: 'pass', on: false, stop: '', have: [], back: {}, extra: {}, st: {}, choice: {}, log: [], pick: null, again: null, ...o }; };
    if (!st.run) newRun();

    const conds = (s, t) => (s.conditions?.pass || []).filter(c => c.type === t), need = s => (s.conditions?.before || []).flatMap(c => c.items.map(i => i.label));
    const gives = s => [...conds(s, 'check').flatMap(c => c.items.map(i => i.label)), ...(s.actions?.length ? ['確認過的需求'] : []), ...(s.action === 'commit' || s.completion === 'shaReported' ? ['版本（SHA）'] : []), ...(s.completion === 'diffUploaded' ? ['程式比較'] : [])];
    // 每一步現在算什麼：沒選這條、這張卡不走、還沒輪到、可以做、過了
    const info = r => R().pathState(flow, { choice: r.choice, closed: id => r.st[id]?.ph === 'done', size: { size: r.size, touchesDb: r.db } });
    const walksOf = r => { const m = info(r); return s => !['dead', 'skip'].includes(m.get(s.id)); }, walks = (r, s) => walksOf(r)(s);
    const TT = (r, s) => r.st[s.id] || (r.st[s.id] = { ph: 'wait', v: {}, done: {}, oks: [], redo: '', why: '' });
    const guarded = s => !!stepOf(s.id).guard && stepOf(s.id).guard.required !== false;
    const ready = (r, s) => need(s).some(n => !r.have.includes(n)) ? 'missing' : guarded(s) && !TT(r, s).oks.includes('protect') ? 'protect' : isDec(s) ? 'choose' : s.actions?.length && !TT(r, s).asked ? 'ask' : 'do';
    const fire = (r, s, ev) => hooks(s).forEach(h => { if (h.ev === ev && h.to) r.log.push(T(`通知 ${A.toName(h.to)}：「${s.name}」${{ start: '開始了', done: '做完了', back: '被退回', stuck: '卡住了' }[ev]}`, `Notify ${A.toName(h.to)}: "${s.name}" ${ev}`)); });
    function advance(r) { // 前面都過了就開始；不走的、沒選到的，等它前面過了才算過
      if (!r.on || r.stop) return;
      const m = info(r);
      for (const s of flow.steps) {
        const t = TT(r, s), v = m.get(s.id);
        if (v === 'open' && ['wait', 'skip', 'dead'].includes(t.ph)) { t.ph = ready(r, s); fire(r, s, t.ph === 'missing' ? 'stuck' : 'start'); }
        else if (v === 'open' && t.ph === 'missing') t.ph = ready(r, s);
        else if (v === 'skip' && t.ph !== 'skip') { t.ph = 'skip'; r.log.push(T(`「${s.name}」${A.WHEN[s.when]}才走，跳過`, `"${s.name}" skipped (${A.WHEN[s.when]})`)); }
        else if (v === 'dead') t.ph = 'dead';
      }
      if (allDone(r) && r.log.at(-1) !== T('走完', 'Done')) r.log.push(T('走完', 'Done'));
    }
    const ON = ['missing', 'choose', 'fail', 'ask', 'do', 'ai', 'audit', 'review', 'protect', 'hold', 'over'];
    const active = r => r.stop ? [] : flow.steps.filter(s => ON.includes(TT(r, s).ph)), allDone = r => { if (!r.on) return false; const m = info(r); return flow.steps.every(s => ['done', 'skip', 'dead'].includes(m.get(s.id))); };
    const overWho = s => s.conditions?.back?.escalate || { kind: 'lead' };
    const okDone = (t, c) => t.oks.filter(o => o.c === c.id).length, okNeed = c => c.mode === 'any' ? 1 : c.mode === 'count' ? c.count : c.who.length;
    // 審核單：同一個人的檢查和同意一張；別人的檢查先走
    function unit(r, s) {
      const t = TT(r, s), left = conds(s, 'judge').filter(c => !t.done[c.id] && c.judge.mode !== 'ai' && c.judge.mode !== 'self'), ok = conds(s, 'approve').find(c => okDone(t, c) < okNeed(c));
      const pend = ok ? ok.who.filter(w => w.kind === 'role' || !t.oks.some(o => o.c === ok.id && o.who === canon(w))) : [], mine = (w, c) => (c.judge.human || []).some(h => canon(h) === canon(w));
      const other = left.find(c => !pend.some(w => mine(w, c)));
      if (other) { const w = other.judge.human?.find(h => can(h, r.me)) || other.judge.human?.[0] || { kind: 'lead' }; return { who: w, checks: left.filter(c => c === other || mine(w, c)), ok: null }; }
      if (!pend.length) return null;
      const open = left.length ? pend.filter(x => left.every(c => mine(x, c))) : pend, w = open.find(x => can(x, r.me)) || open[0];
      if (!w) { const p = pend.find(x => mine(x, left[0])); return { who: p, checks: left.filter(c => mine(p, c)), ok: null }; } // 檢查分給不同的人：先各看各的
      return { who: w, checks: left.filter(c => mine(w, c)), ok };
    }
    function next(r, s) {
      const t = TT(r, s), a = conds(s, 'judge').find(c => ['ai', 'aiThenHuman'].includes(c.judge.mode) && !t.v[c.id]);
      if (a) { t.c = a.id; t.ph = 'ai'; return; }
      for (const c of conds(s, 'judge')) if (c.judge.mode === 'self') t.done[c.id] = 1;
      if (unit(r, s)) { t.ph = 'review'; return; }
      t.ph = 'done'; t.redo = ''; fire(r, s, 'done'); advance(r);
    }
    const cap = (r, s) => R().limitOf(R().backOf(s).max, r.extra[s.id] || 0);
    const target = (r, s, b) => R().backTarget(flow, s.id, b || R().backOf(s), walksOf(r));
    const names = to => join((to.tos || [to.to]).map(id => by.get(id).name));
    function redoFrom(r, to, mark) {
      for (const id of to.range) { r.have = r.have.filter(h => !gives(by.get(id)).includes(h)); r.st[id] = undefined; delete r.choice[id]; }
      advance(r);
      for (const id of to.tos || [to.to]) TT(r, by.get(id)).redo = mark;
    }
    function sendBack(r, s, who, why) {
      const t = TT(r, s), n = r.back[s.id] || 0, max = cap(r, s);
      if (max !== null && n >= max) { t.ph = 'over'; t.why = why; fire(r, s, 'stuck'); r.log.push(T(`「${s.name}」${who} 沒過：${why}。已退回 ${n} 次到上限，等 ${at(overWho(s))} 決定`, `"${s.name}" ${who} said no: ${why}. Limit reached (${n}); waiting for ${at(overWho(s))}`)); return; }
      const to = target(r, s); r.back[s.id] = n + 1;
      r.log.push(T(`${who} 把「${s.name}」退回「${names(to)}」第 ${n + 1} 次：${why}`, `${who} sent "${s.name}" back to "${names(to)}" (#${n + 1}): ${why}`));
      fire(r, s, 'back');
      redoFrom(r, to, T(`退回第 ${n + 1} 次${max ? `，最多 ${max} 次` : ''}`, `back #${n + 1}${max ? ` of ${max}` : ''}`));
    }
    const guardWho = s => { const ids = stepOf(s.id).raw.approval?.eligibleIds || []; return ids.length ? { kind: 'person', id: ids.find(id => 'person:' + id === st.run.me) || ids[0] } : { kind: 'lead' }; };
    const textOf = (s, id) => conds(s, 'judge').find(c => c.id === id)?.text || '';
    const lack = (r, s) => need(s).find(n => !r.have.includes(n));
    const asking = (r, s) => s.actions.find(x => !(TT(r, s).asks || []).includes(x.id));
    function one(r, s) {
      const t = TT(r, s), who = join((s.assignees || []).map(at)) || T('做的人', 'the doer'), you = w => can(w, r.me);
      const J = (rank, col, txt, o = {}) => ({ rank, col, s, t: s.name + T('：', ': ') + txt, short: txt, ...o }), W = (w, v, ve) => you(w) ? J(2, 3, T('等你' + v, 'Waiting for you to ' + ve), { me: 1 }) : J(3, 3, T(`等 ${at(w)} ${v}`, `Waiting for ${at(w)} to ${ve}`));
      switch (t.ph) {
        case 'hold': return J(0, 2, T('先擋著：', 'On hold: ') + t.why, { bad: 1 });
        case 'missing': return J(0, 2, T(`卡住：少了「${lack(r, s)}」`, `Blocked: missing "${lack(r, s)}"`), { bad: 1 });
        case 'over': return you(overWho(s)) ? J(1, 3, T(`退回 ${r.back[s.id]} 次已到上限，等你決定`, `Sent back ${r.back[s.id]} times, waiting for you`), { me: 1 }) : J(1.5, 3, T(`退回 ${r.back[s.id]} 次已到上限，等 ${at(overWho(s))} 決定`, `Sent back ${r.back[s.id]} times, waiting for ${at(overWho(s))}`));
        case 'choose': { const w = (s.decision.who || []).find(you) || s.decision.who?.[0] || { kind: 'lead' }; return { ...W(w, '選', 'choose'), t: you(w) ? T(`等你選「${s.name}」`, `Waiting for you to choose: ${s.name}`) : T(`等 ${at(w)} 選「${s.name}」`, `Waiting for ${at(w)} to choose: ${s.name}`) }; }
        case 'fail': { const w = autoOf(s)?.fail || { kind: 'lead' }; return you(w) ? J(1, 3, T('自動執行失敗，等你決定', 'It failed; waiting for you'), { me: 1, bad: 1 }) : J(1.5, 3, T(`自動執行失敗，等 ${at(w)} 決定`, `It failed; waiting for ${at(w)}`), { bad: 1 }); }
        case 'protect': return W(guardWho(s), '同意', 'approve');
        case 'ask': { const a = asking(r, s); return W((a.who || a.confirm)[0], a.type === 'ask' ? '回答' : '確認需求', a.type === 'ask' ? 'answer' : 'confirm the request'); }
        case 'audit': return J(3, 3, T(`等審查（${stepOf(s.id).raw.review.need} 位）`, `Waiting for review (${stepOf(s.id).raw.review.need})`));
        case 'review': { const u = unit(r, s), n = u.checks.length; return W(u.who, u.ok ? (n ? `看 ${n} 項並同意` : '同意') : `看 ${n} 項`, u.ok ? (n ? `check ${n} and approve` : 'approve') : `check ${n}`); }
        case 'ai': return J(5, 1, T(`AI 在判「${textOf(s, t.c)}」`, `AI is judging "${textOf(s, t.c)}"`));
        default: if (autoOf(s)) return J(5, 1, T(`${A.autoName(autoOf(s))} 在跑${t.redo ? `（${t.redo}）` : ''}`, `${A.autoName(autoOf(s))} is running`)); return (s.assignees || []).some(you) ? J(4, 1, T('等你' + (t.redo ? `重做（${t.redo}）` : '做'), 'Waiting for you' + (t.redo ? ` to redo (${t.redo})` : '')), { me: 1 }) : J(5, 1, T(`${who} ${t.redo ? `重做（${t.redo}）` : '在做'}`, `${who} ${t.redo ? `redoing (${t.redo})` : 'working'}`));
      }
    }
    const ranked = r => active(r).map(s => one(r, s)).sort((a, b) => a.rank - b.rank);
    function status(r) {
      if (r.stop) return { col: 2, t: T('已停掉：', 'Stopped: ') + r.stop, bad: 1 };
      if (!r.on) return { col: 0, t: T('還沒開始', 'Not started') };
      if (allDone(r)) return { col: 4, t: T('走完', 'Done'), done: 1 };
      const l = ranked(r), x = l[0];
      return x ? { ...x, t: x.t + (l.length > 1 ? T(`（另有 ${l.length - 1} 步）`, ` (+${l.length - 1})`) : '') } : { col: 0, t: '' };
    }
    function finish(r, s) {
      const g = gives(s), t = TT(r, s), who = autoOf(s) ? A.autoName(autoOf(s)) : join((s.assignees || []).map(at)) || T('做的人', 'Doer');
      r.have = [...new Set([...r.have, ...g])];
      r.log.push(T(`${who} 完成「${s.name}」${g.length ? '，交了 ' + g.join('、') : ''}`, `${who} finished "${s.name}"${g.length ? ', handed in ' + g.join(', ') : ''}`));
      t.v = {}; t.done = {}; t.oks = t.oks.filter(x => x === 'protect');
      t.tries = 0;
      if (stepOf(s.id).raw.review && !autoOf(s)) t.ph = 'audit'; else next(r, s);
    }
    function aiJudge(r, s, pass) {
      const t = TT(r, s), c = conds(s, 'judge').find(x => x.id === t.c);
      t.v[c.id] = pass ? 'pass' : 'fail';
      r.log.push(T(`AI 判「${c.text}」${pass ? '通過' : '不通過'}`, `AI: "${c.text}" ${pass ? 'pass' : 'fail'}`));
      if (c.judge.mode !== 'ai') return next(r, s);
      if (!pass) return sendBack(r, s, 'AI', T(`「${c.text}」不通過`, `"${c.text}" failed`));
      t.done[c.id] = 1; next(r, s);
    }
    const aiPick = (r, s) => (r.ai === 'pass' ? optsOf(s)[0] : optsOf(s).at(-1));
    function choose(r, s, o, who) {
      const a = s.decision.suggest && aiPick(r, s);
      r.choice[s.id] = o.id; TT(r, s).ph = 'done'; TT(r, s).redo = '';
      r.log.push(T(`${at(who)} 在「${s.name}」選「${o.label}」${a ? `（AI 建議「${a.label}」）` : ''}`, `${at(who)} chose “${o.label}” for "${s.name}"${a ? ` (AI suggested “${a.label}”)` : ''}`));
      fire(r, s, 'done'); advance(r);
    }
    function autoFail(r, s) {
      const t = TT(r, s), a = autoOf(s), n = t.tries || 0;
      if (n < a.retry) { t.tries = n + 1; return void r.log.push(T(`${A.autoName(a)} 失敗，自動重跑第 ${n + 1} 次`, `${A.autoName(a)} failed; retry #${n + 1}`)); }
      t.ph = 'fail'; r.log.push(T(`${A.autoName(a)} 失敗${a.retry ? `，重跑 ${a.retry} 次還是不行` : ''}，等 ${at(a.fail || { kind: 'lead' })} 決定`, `${A.autoName(a)} failed; waiting for ${at(a.fail || { kind: 'lead' })}`)); fire(r, s, 'stuck');
    }
    const start = r => { if (r.on) return; r.on = true; r.log.push(T('開始', 'Start')); advance(r); };
    function forward(r) {
      start(r);
      for (let k = 0; k < 120; k++) { const s = active(r).find(x => ['do', 'ai'].includes(TT(r, x).ph)); if (!s) break; if (TT(r, s).ph !== 'do') aiJudge(r, s, r.ai === 'pass'); else finish(r, s); }
    }
    function startFrom(r, s) { // 找一種走得到這一步的走法，前面的都當過了
      const sc = R().scenarios(flow).list.find(c => c.size.size === r.size && c.size.touchesDb === r.db && c.on.has(s.id)); if (!sc) return false;
      r.on = true;
      const de = R().descendants(flow, s.id);
      for (const x of flow.steps) if (x !== s && !de.has(x.id) && sc.on.has(x.id)) { TT(r, x).ph = 'done'; if (isDec(x)) r.choice[x.id] = sc.choice[x.id]; r.have.push(...gives(x)); }
      r.log.push(T(`從「${s.name}」開始試跑`, `Starting from "${s.name}"`)); advance(r);
      return true;
    }
    const nodeState = r => {
      const mm = info(r);
      return m => {
        const s = by.get(m.id), t = TT(r, s), v = mm.get(s.id);
        if (!r.on) return { c: '', t: isDec(s) ? A.decWho(stepOf(s.id)) : A.whoText(stepOf(s.id)) };
        if (v === 'dead') return { c: 'skip', t: T('沒選這條', 'Not this branch') };
        if (v === 'skip' || !R().runs({ size: r.size, touchesDb: r.db })(s)) return { c: 'skip', t: T('這張卡不走', 'Skipped') };
        if (t.ph === 'done') return { c: 'done', t: isDec(s) ? T(`選了「${labelOf(s, r.choice[s.id])}」`, `Chose “${labelOf(s, r.choice[s.id])}”`) : T('過了', 'Passed') };
        if (['wait', 'skip', 'dead'].includes(t.ph) || r.stop) return { c: '', t: T('還沒輪到', 'Not yet') };
        const x = one(r, s);
        return { c: x.bad ? 'bad' : x.me ? 'me' : 'act', t: x.short };
      };
    };
    const current = r => { const list = ranked(r); return { list, s: active(r).find(x => x.id === r.pick) || list[0]?.s || null }; };

    function draw() {
      const r = st.run, now = status(r), { list, s } = current(r), t = s && TT(r, s);
      const ag = r.again && r.choice[r.again] !== undefined && by.get(r.again), chosen = r.on && !r.stop ? flow.steps.filter(x => isDec(x) && r.choice[x.id] !== undefined) : [];
      const B = (a, l, c = '') => `<button type="button" class="btn small ${c}" data-r="${esc(a)}">${l}</button>`, ask = z => `<textarea data-why rows="2" aria-label="${z}" placeholder="${z}"></textarea>`;
      let body = '', btn = '';
      if (ag) { body = `<p data-nt>${T(`「${esc(ag.name)}」原本選「${esc(labelOf(ag, r.choice[ag.id]))}」。改了之後，它後面做過的都要重來；已經送出去的通知、API 不會收回。`, `"${esc(ag.name)}" was “${esc(labelOf(ag, r.choice[ag.id]))}”. Everything after it is redone; what was already sent is not recalled.`)}</p>${ask(T('改選要寫原因', 'Reason to change'))}`; btn = optsOf(ag).filter(o => o.id !== r.choice[ag.id]).map(o => B('re:' + o.id, T('改選「', 'Change to “') + `<span data-nt>${esc(o.label)}</span>` + T('」', '”'), 'primary')).join('') + B('noag', T('不改了', 'Cancel')); }
      else if (!r.on) body = `<p>${T('快轉會自動走到要人決定的地方。也可以點地圖上的一格，從那一步開始。', 'Fast-forward runs until a person must decide. Or click a step on the map to start there.')}</p>`;
      else if (r.stop) body = `<p>${T('這張卡停掉了。', 'This card is stopped.')}</p>`;
      else if (!s) body = `<p>${T('這張卡走完了。', 'This card is done.')}</p>`;
      else if (t.ph === 'missing') { body = `<p>${T('開始前要有的還沒到齊，補上就會自動往下走。', 'Something it needs is missing.')}</p>`; btn = B('fill', T('補上', 'Add ') + `「${esc(lack(r, s))}」`, 'primary'); }
      else if (t.ph === 'choose') { const a = s.decision.suggest && aiPick(r, s); body = `<p>${a ? `<b data-nt>${esc(at(s.decision.suggest))} ${T('建議選「', 'suggests “')}${esc(a.label)}${T('」', '”')}</b><br><span class="muted">${T('理由：試跑不會真的問，實際由 AI 寫', 'The real reason is written by the AI')}</span>` : T('選一個答案，卡片就照那條走。', 'Pick an answer; the card follows it.')}${t.redo ? `<br><span class="muted" data-nt>${esc(t.redo)}${T('，要重選', ', choose again')}</span>` : ''}</p>`; btn = optsOf(s).map(o => B('op:' + o.id, `<span data-nt>${esc(o.label)}</span>${o.end ? T('（結束）', ' (ends)') : ''}`, a === o ? 'primary' : '')).join(''); }
      else if (t.ph === 'fail') { body = `<p data-nt>${T('由 ', 'Decided by ')}${esc(at(autoOf(s)?.fail || { kind: 'lead' }))}${T(' 決定。', '.')}</p>${ask(T('放行或停掉要寫原因', 'Reason to release or stop'))}`; btn = B('rerun', T('再跑一次', 'Run again'), 'primary') + B('fforce', T('放行', 'Release')) + B('stop', T('停掉', 'Stop'), 'danger-outline'); }
      else if (t.ph === 'do' && autoOf(s)) { body = `<p data-nt>${esc(A.autoName(autoOf(s)))} ${T('正在跑。試跑不會真的送出。', 'is running. Nothing is really sent.')}${t.tries ? T(`已重跑 ${t.tries} 次。`, ` Retried ${t.tries}.`) : ''}</p>`; btn = B('finish', T('成功了', 'It worked')) + B('afail', T('失敗了', 'It failed')); }
      else if (t.ph === 'ask') { const a = asking(r, s); body = `<p>${a.type === 'ask' ? T('先問問題，答完、重點確認過才開始做。', 'Questions come first.') : T('先整理成需求，確認後鎖版。', 'The request is drafted and confirmed first.')}</p>`; btn = B('asked', a.type === 'ask' ? T('答完了', 'Answered') : T('確認需求', 'Confirmed'), 'primary'); }
      else if (t.ph === 'do') { const g = gives(s); body = `<p data-nt>${esc(join((s.assignees || []).map(at)))} ${T('在做。', 'is working.')}${g.length ? T('做完要交：', ' Hand in: ') + esc(join(g)) : ''}</p>`; btn = B('finish', T('做完了', 'Finished')); }
      else if (t.ph === 'ai') { body = `<p>${T('另一隻 AI 在判，一定要寫理由。', 'Another AI judges and must give a reason.')}</p>`; btn = B('aiOk', T('AI 判通過', 'AI: pass')) + B('aiNo', T('AI 判不通過', 'AI: fail')); }
      else if (t.ph === 'audit') { body = `<p>${T('標完成後要審過才算完成，審查的人不能是做的人。', 'It must pass review before it counts as done.')}</p>${ask(T('要改，寫原因', 'Reason for changes'))}`; btn = B('audOk', T('審查通過', 'Review passed'), 'primary') + B('audNo', T('要改', 'Needs changes')); }
      else if (t.ph === 'review') {
        const u = unit(r, s), over = u.checks.some(c => t.v[c.id] === 'fail'), b = R().backOf(s), to = target(r, s);
        body = `${u.checks.length ? `<div class="fe-sheet">${u.checks.map(c => `<label><input type="checkbox" data-ck="${esc(c.id)}"><span data-nt>${esc(c.text)}${t.v[c.id] ? `<small class="${t.v[c.id] === 'fail' ? 'bad' : ''}">${t.v[c.id] === 'pass' ? T('AI 判通過', 'AI: pass') : T('AI 判不通過', 'AI: fail')}</small>` : ''}</span></label>`).join('')}</div>` : ''}${ask(over ? T('退回，或推翻 AI 的判定，要寫原因', 'Reason to send back or overrule the AI') : T('退回要寫原因', 'Reason to send back'))}<p class="muted small" data-nt>${esc(T(`退回會到「${names(to)}」，${b.max ? `最多 ${cap(r, s)} 次` : '沒有上限'}；已退回 ${r.back[s.id] || 0} 次`, `Goes back to "${names(to)}", ${b.max ? `up to ${cap(r, s)}` : 'no limit'}; ${r.back[s.id] || 0} so far`))}</p>`;
        const others = u.ok && u.ok.mode !== 'all' ? u.ok.who.filter(w => canon(w) !== canon(u.who)) : [];
        btn = B('pass', `<span data-nt>${esc(at(u.who))}</span>` + (u.ok ? T(' 通過並同意', ': pass and approve') : T(' 確認', ': confirm')), 'primary') + others.map(w => B('any:' + JSON.stringify(w), T('改由 ', 'Or ') + `<span data-nt>${esc(at(w))}</span>` + T(' 同意', ''))).join('') + B('no', T('退回', 'Send back'));
      } else if (t.ph === 'protect') { body = `<p>${T('平台保護：', 'Platform protection: ')}<span data-nt>${esc(stepOf(s.id).guard.text.replace(/^🔒\s*/u, ''))}</span></p>${ask(T('不同意要寫原因', 'Reason if you refuse'))}`; btn = B('prot', `<span data-nt>${esc(at(guardWho(s)))}</span>` + T(' 同意', ' approves'), 'primary') + B('pback', T('不同意，退回前一步', 'Refuse: back one step')) + B('hold', T('先擋著', 'Hold')) + B('stop', T('停掉', 'Stop'), 'danger-outline'); }
      else if (t.ph === 'hold') { body = `<p data-nt>${T('先擋著：', 'On hold: ')}${esc(t.why)}${T('。已過的測試和同意都留著。', '. What already passed is kept.')}</p>`; btn = B('unhold', T('可以了，回到等同意', 'Release the hold'), 'primary'); }
      else if (t.ph === 'over') { body = `<p data-nt>${T('由 ', 'Decided by ')}${esc(at(overWho(s)))}${T(' 決定。', '.')}<br><span class="muted">${T('最後一次原因：', 'Last reason: ')}${esc(t.why)}</span></p>${ask(T('放行或停掉要寫原因', 'Reason to release or stop'))}`; btn = B('again', T('再給一次', 'One more try')) + B('force', T('放行', 'Release')) + B('stop', T('停掉', 'Stop'), 'danger-outline'); }
      const auto = !r.on || active(r).some(x => ['do', 'ai'].includes(TT(r, x).ph));
      const segs = (attr, cur, l) => `<span class="fe-seg">${l.map(([k, z]) => `<button type="button" data-${attr}="${esc(k)}" aria-pressed="${String(cur) === String(k)}"><span data-nt>${esc(z)}</span></button>`).join('')}</span>`;
      host.innerHTML = `<div class="fe-opt"><span class="muted small">${T('用誰的眼睛看', 'See it as')}</span>${segs('me', r.me, eyes.map(p => ['person:' + p.id, p.name]))}${segs('size', r.size, [['major', T('大改', 'Big')], ['minor', T('小改', 'Small')]])}${segs('db', r.db ? 1 : 0, [[0, T('沒動資料庫', 'No database')], [1, T('動資料庫', 'Database')]])}${segs('ai', r.ai, [['pass', T('快轉時 AI 判過', 'AI passes')], ['fail', T('判不過', 'AI fails')]])}<span class="grow"></span><span class="muted small">${T('不存檔，也不動卡片', 'Nothing is saved')}</span></div>
        <div class="fe-board">${COLS.map(([z, e], k) => `<div class="col"><h4>${T(z, e)}</h4>${now.col === k ? `<div class="card"><small class="muted">${T('試跑的卡', 'Test card')}</small><div class="say${now.me ? ' me' : now.bad ? ' bad' : now.done ? ' done' : ''}" data-nt>${esc(now.t)}</div></div>` : ''}</div>`).join('')}</div>
        ${A.mapHtml(nodeState(r), r.choice)}
        <div class="fe-run2"><div class="act">${list.length > 1 && !ag ? `<div class="fe-chips picks" aria-label="${T('現在同時在走的步驟', 'Steps running now')}">${list.map(x => `<button type="button" class="fe-chip" data-pick="${esc(x.s.id)}" aria-pressed="${x.s === s}"><span data-nt>${esc(x.s.name)}</span></button>`).join('')}</div>` : ''}<h3 data-nt>${ag ? T('改選', 'Change the answer') : s ? esc(one(r, s).t) : esc(now.t)}</h3>${s && !ag && !isDec(s) ? `<p class="muted small" data-nt>${T('負責：', 'Owner: ')}${esc(A.whoText(stepOf(s.id)))}</p>` : ''}${body}<div class="btns">${btn}<span class="grow"></span>${auto && !ag ? B('ff', T('快轉到要人決定的地方', 'Fast-forward'), btn ? '' : 'primary') : ''}${r.on ? B('reset', T('從頭再走', 'Start over')) : ''}</div>${chosen.length && !ag ? `<p class="muted small">${T('選過：', 'Chosen: ')}${chosen.map(x => `<span data-nt>${esc(x.name)} ${esc(labelOf(x, r.choice[x.id]))}</span> <button type="button" class="link" data-ag="${esc(x.id)}">${T('改選', 'change')}</button>`).join('　')}</p>` : ''}<p class="error" role="alert"></p></div>
        <div class="log"><h4>${T('紀錄', 'Log')}</h4>${r.log.length ? `<ol>${r.log.map(l => `<li data-nt>${esc(l)}</li>`).join('')}</ol>` : `<span class="muted">${T('還沒有', 'Nothing yet')}</span>`}</div></div>`;
      A.layout(); A.edges(host);
      const map = host.querySelector('.fe-map'), node = s && map.querySelector(`.fe-node[data-id="${CSS.escape(s.id)}"]`); // 走到哪捲到哪
      if (node) { const a = node.getBoundingClientRect(), b2 = map.getBoundingClientRect(); if (a.right > b2.right - 20 || a.left < b2.left + 20) map.scrollLeft += a.left - b2.left - b2.width / 2 + a.width / 2; }
      const ol = host.querySelector('.log ol'); if (ol) ol.scrollTop = ol.scrollHeight;
      opts.afterDraw?.(host);
    }
    const keep = r => ({ me: r.me, size: r.size, db: r.db, ai: r.ai });
    function act(a) {
      const r = st.run, { s } = current(r), t = s && TT(r, s), box = host.querySelector('[data-why]'), why = box?.value.trim() || '';
      const err = z => { host.querySelector('.act .error').textContent = z; }, noWhy = () => { if (why) return false; err(T('請先寫原因', 'Write a reason first')); box?.focus(); return true; };
      if (a === 'reset') newRun(keep(r));
      else if (a === 'ff') forward(r);
      else if (a.startsWith('op:')) choose(r, s, optsOf(s).find(o => o.id === a.slice(3)), (s.decision.who || []).find(w => can(w, r.me)) || s.decision.who?.[0] || { kind: 'lead' });
      else if (a === 'afail') autoFail(r, s);
      else if (a === 'rerun') { t.ph = 'do'; t.tries = 0; r.log.push(T(`再跑一次「${s.name}」`, `Running "${s.name}" again`)); }
      else if (a === 'fforce') { if (noWhy()) return; r.log.push(T(`放行「${s.name}」：${why}`, `Released "${s.name}": ${why}`)); finish(r, s); }
      else if (a === 'noag') r.again = null;
      else if (a.startsWith('re:')) { if (noWhy()) return; const d = by.get(r.again), o = optsOf(d).find(x => x.id === a.slice(3)), w = (d.decision.who || [])[0] || { kind: 'lead' }; r.log.push(T(`${at(w)} 改選「${d.name}」：${why}`, `${at(w)} changed "${d.name}": ${why}`)); const de = [...R().descendants(flow, d.id)]; redoFrom(r, { to: d.id, tos: [d.id], range: [d.id, ...de] }, ''); r.again = null; choose(r, d, o, w); }
      else if (a === 'fill') { const m = lack(r, s); r.have.push(m); r.log.push(T(`補上「${m}」`, `Added "${m}"`)); advance(r); }
      else if (a === 'asked') { const x = asking(r, s); t.asks = [...(t.asks || []), x.id]; t.asked = t.asks.length >= s.actions.length; r.log.push(T(`「${s.name}」${x.type === 'ask' ? '問完了' : '需求確認了'}`, `"${s.name}" ${x.type === 'ask' ? 'answered' : 'request confirmed'}`)); t.ph = ready(r, s); }
      else if (a === 'finish') finish(r, s);
      else if (a === 'aiOk' || a === 'aiNo') aiJudge(r, s, a === 'aiOk');
      else if (a === 'audOk') { r.log.push(T(`「${s.name}」審查通過`, `"${s.name}" passed review`)); next(r, s); }
      else if (a === 'audNo') { if (noWhy()) return; r.log.push(T(`「${s.name}」審查要改：${why}`, `"${s.name}" needs changes: ${why}`)); t.ph = 'do'; t.redo = T('審查要改', 'changes asked'); }
      else if (a === 'pass' || a.startsWith('any:')) {
        const u = unit(r, s), left = u.checks.filter(c => !host.querySelector(`[data-ck="${CSS.escape(c.id)}"]`).checked);
        if (left.length) return err(T(`還有 ${left.length} 項沒勾`, `${left.length} not ticked`));
        if (u.checks.some(c => t.v[c.id] === 'fail') && noWhy()) return;
        const w = a === 'pass' ? u.who : JSON.parse(a.slice(4));
        u.checks.forEach(c => { t.done[c.id] = 1; if (t.v[c.id] === 'fail') r.log.push(T(`${at(w)} 推翻 AI，「${c.text}」算通過：${why}`, `${at(w)} overruled the AI on "${c.text}": ${why}`)); });
        if (u.ok) t.oks.push({ c: u.ok.id, who: canon(w) });
        r.log.push(T(`${at(w)} ${u.ok ? '看過並同意' : '確認'}「${s.name}」`, `${at(w)} ${u.ok ? 'approved' : 'confirmed'} "${s.name}"`)); next(r, s);
      } else if (a === 'no') { if (noWhy()) return; sendBack(r, s, at(unit(r, s).who), why); }
      else if (a === 'prot') { t.oks.push('protect'); r.log.push(T(`${at(guardWho(s))} 同意「${s.name}」`, `${at(guardWho(s))} approved "${s.name}"`)); t.ph = ready(r, s); }
      else if (a === 'pback') { if (noWhy()) return; const to = target(r, s, { to: 'prev' }); r.log.push(T(`不同意「${s.name}」，退回「${names(to)}」：${why}`, `"${s.name}" refused, back to "${names(to)}": ${why}`)); redoFrom(r, to, T('不同意退回', 'refused')); }
      else if (a === 'hold') { if (noWhy()) return; t.why = why; t.ph = 'hold'; r.log.push(T(`先擋著：${why}`, `On hold: ${why}`)); }
      else if (a === 'unhold') { t.ph = 'protect'; r.log.push(T('解除，回到等同意', 'Hold released')); }
      else if (a === 'again') { const w = t.why; r.extra[s.id] = (r.extra[s.id] || 0) + 1; r.log.push(T(`${at(overWho(s))} 再給一次`, `${at(overWho(s))}: one more try`)); sendBack(r, s, at(overWho(s)), w); }
      else if (a === 'force') {
        if (noWhy()) return;
        r.log.push(T(`${at(overWho(s))} 放行「${s.name}」：${why}`, `${at(overWho(s))} released "${s.name}": ${why}`));
        for (const c of conds(s, 'judge')) { t.v[c.id] = 'pass'; t.done[c.id] = 1; }
        for (const c of conds(s, 'approve')) while (okDone(t, c) < okNeed(c)) t.oks.push({ c: c.id, who: 'release' });
        next(r, s);
      } else if (a === 'stop') { if (noWhy()) return; r.stop = why; r.log.push(T(`停掉：${why}`, `Stopped: ${why}`)); }
      draw();
    }
    function pickNode(id) {
      const r = st.run, x = by.get(id);
      r.again = null;
      if (active(r).includes(x)) { r.pick = x.id; return draw(); }
      if (info(r).get(x.id) === 'skip') { host.querySelector('.act .error').textContent = T('這張卡不走這一步', 'This card skips that step'); return; }
      const old = st.run; newRun(keep(r)); if (!startFrom(st.run, x)) { st.run = old; host.querySelector('.act .error').textContent = T('這種卡走不到這一步', 'This kind of card never gets there'); return; } draw();
    }
    host.onclick = e => {
      const b = e.target.closest('button, .fe-node'); if (!b) return;
      const d = b.dataset, r = st.run;
      if (d.r) return act(d.r);
      if (d.me) { r.me = d.me; return draw(); }
      if (d.ai) { r.ai = d.ai; return draw(); }
      if (d.size) { newRun({ ...keep(r), size: d.size }); return draw(); }
      if (d.db) { newRun({ ...keep(r), db: d.db === '1' }); return draw(); }
      if (d.pick) { r.pick = d.pick; return draw(); }
      if (d.ag) { r.again = d.ag; return draw(); }
      if (d.scr) { const m = host.querySelector('.fe-map'); return m.scrollBy({ left: Number(d.scr) * m.clientWidth * .7, behavior: 'smooth' }); }
      if ('fit' in d) { st.fit = !st.fit; return draw(); }
      if (d.id) pickNode(d.id); else if (d.dec) pickNode(d.dec);
    };
    host.onkeydown = e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.fe-node')) { e.preventDefault(); pickNode(e.target.dataset.id); } };
    draw();
  }
  globalThis.AigileFlowRun = { mount, edges: (host, A) => A.edges(host) };
})();
