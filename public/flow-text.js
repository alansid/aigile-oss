// 打字版流程的解析：一行一條，固定寫法變成規則，其他都是檢查項目。純函式：不碰 DOM、不打 API、不存東西
// 瀏覽器用 <script> 載入、伺服器用 import '../public/flow-text.js' 讀同一份（globalThis.AigileFlowText），兩邊認的才會一樣
// parse(lines, ctx)：lines＝[{ id, text, refs?, as?, judge? }]；ctx＝{ people: [{ id, name, kind: 'human'|'ai' }], roles: [{ id, name, humans, ais }], steps: [{ id, name }], stepId, action }
// 打的字只當資料：這裡只認寫法，不執行、不組成指令
(() => {
  const MAX = { lines: 40, text: 200, hours: 720 };
  const ITEMS = { sha: '版本（SHA）', diff: '程式比較', tests: '測試報告', req: '確認過的需求', spec: '規格文件', link: '連結' };
  const KEY = { 版本: 'sha', sha: 'sha', '版本（sha）': 'sha', '版本(sha)': 'sha', commit: 'sha', 程式比較: 'diff', diff: 'diff', 測試報告: 'tests', 確認過的需求: 'req', 規格文件: 'spec', 規格: 'spec', 連結: 'link' };
  const itemOf = raw => { const label = raw.trim().slice(0, 100), key = KEY[label.toLowerCase()]; return key ? { key, label: ITEMS[key] } : { key: 'written', label }; };
  const SPECIAL = [['專案負責人', { kind: 'lead' }], ['提出的人', { kind: 'requester' }]];
  const HUMAN_ONLY = new Set(['lead', 'requester']);

  // 一行裡的 @：先認 refs（挑人時記的），再照名單認最長的名字；同名不只一位、名單沒有的都標出來；沒挑過、角色跟人同名就當角色
  function mentions(line, ctx) {
    const text = String(line.text || ''), out = [];
    const refs = (Array.isArray(line.refs) ? line.refs : []).filter(r => r && typeof r.label === 'string' && r.label.startsWith('@') && r.label.length > 1);
    const names = [...SPECIAL.map(([name, who]) => ({ name, who })), ...(ctx.roles || []).flatMap(r => [...new Set([r.name, r.id])].filter(Boolean).map(name => ({ name, who: { kind: 'role', id: r.id } }))), ...(ctx.people || []).map(p => ({ name: p.name, who: { kind: 'person', id: p.id } }))].filter(x => x.name);
    const known = w => HUMAN_ONLY.has(w.kind) || (w.kind === 'role' ? (ctx.roles || []).some(r => r.id === w.id) : w.kind === 'person' && (ctx.people || []).some(p => p.id === w.id));
    for (let i = text.indexOf('@'); i >= 0; i = text.indexOf('@', i + 1)) {
      const rest = text.slice(i);
      const ref = refs.filter(r => rest.startsWith(r.label)).sort((a, b) => b.label.length - a.label.length)[0];
      const hits = names.filter(x => rest.toLowerCase().startsWith('@' + x.name.toLowerCase())).sort((a, b) => b.name.length - a.name.length);
      const best = hits.filter(x => x.name.length === hits[0].name.length);
      const all = [...new Map(best.map(x => [x.who.kind + '/' + (x.who.id || ''), x.who])).values()], roles = all.filter(w => w.kind === 'role');
      const uniq = roles.length === 1 && all.every(w => w.kind === 'role' || w.kind === 'person') ? roles : all;
      if (ref && (!hits.length || ref.label.length >= hits[0].name.length + 1)) {
        const who = { kind: ref.kind, ...(HUMAN_ONLY.has(ref.kind) ? {} : { id: ref.id }) };
        out.push({ from: i, to: i + ref.label.length, label: ref.label, ...(known(who) ? { who } : { problem: 'unknownWho' }) });
      } else if (hits.length) out.push({ from: i, to: i + 1 + hits[0].name.length, label: text.slice(i, i + 1 + hits[0].name.length), ...(uniq.length === 1 ? { who: uniq[0] } : { problem: 'ambiguousWho' }) });
      else { const m = /^@[^\s，,、。；;：:@]*/.exec(rest)[0]; out.push({ from: i, to: i + m.length, label: m, problem: 'unknownWho' }); }
      i = out.at(-1).to - 1;
    }
    return out;
  }
  // 把 @ 換成記號再比對寫法，名字裡有空白或「同意」也不會認錯
  const shape = (text, ms) => { let s = '', at = 0; ms.forEach((m, n) => { s += text.slice(at, m.from) + `\u0001${n}\u0002`; at = m.to; }); return (s + text.slice(at)).replace(/\s+/g, ' ').trim().replace(/[。.]$/, ''); };
  const W = '\\u0001\\d+\\u0002', LIST = `(${W}(?:\\s*(?:[、,，和或與]|and|or)\\s*${W})*)`, C = '\\s*[，,]\\s*';
  const RE = {
    who: new RegExp(`^${LIST} ?(?:做|負責)(?:\\s*[·・，,]\\s*(?:只有)?(大改|小改|動到?資料庫)才走)?$`),
    when: /^(?:只有)?(大改|小改|動到?資料庫)(?:才走)$/,
    need: /^開始前要有 ?(.+)$/,
    io: /^要交 ?(.+)$/,
    approve: new RegExp(`^${LIST} ?(都同意|全部同意|任一位同意|(\\d+) ?位同意|同意)$`),
    back: new RegExp(`^(?:(?:不同意|不符合)就)?退回(?:到)? ?(.*?)(?:${C}最多 ?(\\d+) ?次)?(?:${C}超過(?:就)?找 ?(${W}))?$`),
    timeout: new RegExp(`^(半|\\d+) ?(天|小時)沒動就(?:提醒|找) ?(${W})(?:${C}再 ?(半|\\d+) ?(天|小時)(?:就)?找 ?(${W}))?$`),
    ask: new RegExp(`^先問 ?${LIST}(?:${C}最多 ?(\\d+) ?輪)?(?:${C}沒人答就照建議做)?$`),
    gate: /^要先(?:等|符合)[ ：:]?「?(.+?)」? ?(審查通過|自動做完成功|做完成功|成功|外面觸發過關|觸發過關)$/,
    intake: new RegExp(`^整理成需求(?:草稿)?${C}${LIST} ?(?:確認後鎖版|確認|看過)$`),
  };
  const WHEN_KEY = k => (k === '大改' ? 'major' : k === '小改' ? 'minor' : 'db');
  const hoursOf = (n, unit) => (n === '半' ? 12 : Number(n) * (unit === '天' ? 24 : 1));
  const split = s => s.split(/[、，,]/).map(x => x.trim()).filter(Boolean);

  const isAi = (w, ctx) => (w.kind === 'person' ? (ctx.people || []).some(p => p.id === w.id && p.kind === 'ai') : w.kind === 'role' ? ((r => !!r && r.ais > 0)((ctx.roles || []).find(x => x.id === w.id))) : false);
  const hasHuman = (w, ctx) => (HUMAN_ONLY.has(w.kind) ? true : w.kind === 'person' ? (ctx.people || []).some(p => p.id === w.id && p.kind === 'human') : ((r => !!r && r.humans > 0)((ctx.roles || []).find(x => x.id === w.id))));
  const nameOf = (w, ctx) => (w?.kind === 'lead' || !w ? '專案負責人' : w.kind === 'requester' ? '提出的人' : w.kind === 'role' ? (ctx.roles || []).find(r => r.id === w.id)?.name || w.id : (ctx.people || []).find(p => p.id === w.id)?.name || '（已不在專案）');
  // 為什麼不能同意：角色裡一個人、一隻 AI 都沒有，不要說成「是 AI」
  const isEmpty = (w, ctx) => w.kind === 'role' && !((ctx.roles || []).find(r => r.id === w.id)?.ais > 0);
  // 角色裡只有 AI＝專案角色沒替人類設，不是「角色是 AI」；指名的那位真的是 AI 才寫「是 AI」
  const notHuman = (list, ctx) => [[list.filter(w => isEmpty(w, ctx)), n => `專案裡沒有人是 ${n}`], [list.filter(w => w.kind === 'role' && !isEmpty(w, ctx)), n => `專案裡沒有人類設成 ${n} 角色（只有 AI；到專案成員替人加上這個角色）`], [list.filter(w => w.kind !== 'role'), n => `${n} 是 AI`]]
    .filter(([ws]) => ws.length).map(([ws, say]) => say(ws.map(w => nameOf(w, ctx)).join('、'))).join('；');
  const uniqWho = list => [...new Map(list.map(w => [w.kind + '/' + (w.id || ''), w])).values()];

  const skillText = skills => '用技能 ' + skills.map(({ name, version }) => name + (version ? `@${version}` : '')).join('、');

  function parse(lines, ctx = {}) {
    const out = { assignees: [], when: 'always', need: [], io: [], gates: [], approve: [], back: null, timeout: null, checks: [], actions: [], skills: [], spans: [], tokens: [], problems: [], warnings: [] };
    const rows = (Array.isArray(lines) ? lines : []).slice(0, MAX.lines), later = [];
    let whenSet = false;
    for (const line of rows) {
      const text = String(line?.text || '').slice(0, MAX.text);
      if (!text.trim()) continue;
      const skillLine = line.as !== 'check' && /^(?:用技能|use skills?)(?:\s+|$)(.*)$/i.exec(text.trim());
      if (skillLine) {
        const lineId = line.id;
        const problem = (code, message) => out.problems.push({ lineId, code, message, fixes: [] });
        out.spans.push({ lineId, kind: 'skills', from: 0, to: text.length });
        for (const value of skillLine[1].split(/[、，,]/)) {
          const match = /^([^@、，,]+?)(?:@(\d+))?$/.exec(value.trim());
          const version = match?.[2] === undefined ? null : Number(match[2]);
          const name = match?.[1].trim();
          if (!name || (version !== null && (!Number.isSafeInteger(version) || version < 1))) {
            problem('invalidSkill', '請填技能名稱，指定版本時在名稱後加 @版本號');
            continue;
          }
          const key = name.toLowerCase();
          const skill = ctx.skills?.find(x => x.name.toLowerCase() === key && x.status === 'published');
          if (out.skills.some(x => x.name.toLowerCase() === key)) {
            problem('duplicateSkill', `技能「${name}」已指定`);
            continue;
          }
          out.skills.push({ name: skill?.name || name, version, lineId });
          if (ctx.skills && !skill) problem('unknownSkill', `找不到已上架的技能「${name}」`);
          else if (skill && version !== null && !skill.versions.includes(version)) problem('unknownSkillVersion', `找不到技能「${name}」第 ${version} 版`);
        }
        continue;
      }
      const ms = mentions({ ...line, text }, ctx), s = shape(text, ms), lineId = line.id;
      out.tokens.push(...ms.map(m => ({ lineId, from: m.from, to: m.to, label: m.label, ...(m.who ? { who: m.who } : {}) })));
      const span = kind => out.spans.push({ lineId, kind, from: 0, to: text.length });
      const bad = (code, message, fixes = []) => out.problems.push({ lineId, code, message, fixes });
      const asCheck = { label: '當成檢查項目', as: 'check' };
      const idx = str => [...String(str || '').matchAll(/\u0001(\d+)\u0002/g)].map(m => ms[Number(m[1])]);
      const whos = str => uniqWho(idx(str).filter(m => m.who).map(m => m.who));
      // 這行用到的 @ 有問題：標「要你看一下」，不產生規則
      const badWho = str => {
        const m = idx(str).find(x => x.problem);
        if (!m) return false;
        bad(m.problem, m.problem === 'unknownWho' ? `「${m.label}」不在這個專案，請重新挑人` : `「${m.label}」不只一位，請從清單挑一位`, [asCheck]);
        return true;
      };
      let m;
      if (line.as === 'check') { later.push({ lineId, line, text, ms }); span('check'); continue; }
      if ((m = RE.who.exec(s))) {
        span('who');
        if (badWho(m[1])) continue;
        if (whos(m[1]).some(w => w.kind === 'requester' || w.kind === 'lead')) { bad('unknownWho', '「誰做」要是人、AI 或角色', [asCheck]); continue; }
        if (m[2] && whenSet) { bad('duplicate', '「什麼時候走」寫了兩次，只能留一行', [asCheck]); continue; }
        if (m[2]) { whenSet = true; out.when = WHEN_KEY(m[2]); out.spans.at(-1).when = true; }
        out.assignees = uniqWho([...out.assignees, ...whos(m[1])]);
      } else if ((m = RE.when.exec(s))) {
        span('when');
        if (whenSet) { bad('duplicate', '「什麼時候走」寫了兩次，只能留一行', [asCheck]); continue; }
        whenSet = true; out.when = WHEN_KEY(m[1]);
      } else if ((m = RE.need.exec(s)) || ((m = RE.io.exec(s)) && (/^要交[ ：:]/.test(s) || KEY[split(m[1])[0]?.toLowerCase()]))) { // 「要交代清楚」不是要交：要空一格，或第一樣是認得的東西
        const kind = s.startsWith('要交') ? 'io' : 'need', items = split(text.trim().replace(kind === 'io' ? /^要交\s*[：:]?\s*/ : /^開始前要有\s*[：:]?\s*/, '').replace(/[。.]$/, '')).map(itemOf);
        span(kind);
        for (const it of items) if (!out[kind].some(x => x.key === it.key && x.label === it.label)) out[kind].push({ ...it, lineId });
      } else if ((m = RE.approve.exec(s))) {
        span('approve');
        if (badWho(m[1])) continue;
        const who = whos(m[1]), ai = who.filter(w => !hasHuman(w, ctx));
        if (ai.length) {
          const left = who.filter(w => hasHuman(w, ctx)), names = ai.map(w => nameOf(w, ctx)).join('、');
          bad('approveAi', `同意只認人，${notHuman(ai, ctx)}`, [{ label: `改成 @${nameOf(left[0], ctx)} 同意`, text: `@${nameOf(left[0], ctx)} 同意` }, ai.some(w => isEmpty(w, ctx)) ? asCheck : { label: `當成檢查項目讓 ${names} 判`, as: 'check' }]);
          continue;
        }
        const n = m[3] ? Number(m[3]) : 0, one = who.length === 1 && who[0].kind !== 'role';
        const mode = one ? 'any' : n ? 'count' : /任一位/.test(m[2]) || (m[2] === '同意' && (/或|or/.test(m[1].replace(/\u0001\d+\u0002/g, '')) || who.length === 1)) ? 'any' : 'all';
        if (mode === 'count' && (n < 1 || n > 20)) { bad('badCount', '幾位同意要是 1～20', [asCheck]); continue; }
        out.approve.push({ lineId, who, mode, ...(mode === 'count' ? { count: n } : {}) });
      } else if ((m = RE.gate.exec(s))) { // 要先符合：指到同流程另一步，平台查那一步現在的狀態
        span('gate');
        const steps = ctx.steps || [], name = m[1].trim(), t = steps.find(x => x.name === name), fact = m[2] === '審查通過' ? 'review' : 'auto';
        if (!t || t.id === ctx.stepId) { bad('unknownStep', !t ? `沒有「${name}」這一步` : '要先符合要指到別的步驟', [asCheck]); continue; }
        if (out.gates.some(g => g.step === t.id && g.fact === fact)) { bad('duplicate', '同一個條件寫了兩次', [asCheck]); continue; }
        out.gates.push({ lineId, step: t.id, fact });
      } else if ((m = RE.back.exec(s)) && (/^(?:不同意|不符合)就退回/.test(s) || (/^退回/.test(s) && (ctx.steps || []).some(x => x.name === m[1].trim())))) { // 只寫「退回 …」要對得到步驟才算
        span('back');
        if (badWho(m[3])) continue;
        if (out.back) { bad('duplicate', '「退回」寫了兩次，一步只能有一行', [asCheck]); continue; }
        const steps = ctx.steps || [], at = steps.findIndex(x => x.id === ctx.stepId), name = m[1].replace(/^「|」$/g, '').trim();
        const prev = /^(?:前一步|上一步)$/.test(name), early = steps.findIndex((x, i) => x.name === name && i <= (at < 0 ? steps.length : at)), k = prev ? at - 1 : early >= 0 ? early : steps.findIndex(x => x.name === name); // 寫到後面也認（執行時本步重做，flow-rules 提醒）
        if (!name || (prev ? at === 0 : k < 0)) {
          bad('unknownStep', !name ? '要退回到哪一步？' : prev ? '這是第一步，沒有前一步可以退' : `沒有「${name}」這一步`, [...(at > 0 ? [{ label: `退回 ${steps[at - 1].name}`, text: `不同意就退回 ${steps[at - 1].name}` }] : []), asCheck]);
          continue;
        }
        const max = m[2] === undefined ? null : Number(m[2]);
        if (max !== null && (max < 1 || max > 20)) { bad('badCount', '最多退回幾次要是 1～20', [asCheck]); continue; }
        const esc = whos(m[3])[0];
        if (esc && !hasHuman(esc, ctx)) { bad('approveAi', `超過要找人決定，${notHuman([esc], ctx)}`, [asCheck]); continue; }
        out.back = { lineId, to: prev ? 'prev' : steps[k].id, max, ...(esc ? { escalate: esc } : {}) };
      } else if ((m = RE.timeout.exec(s))) {
        span('timeout');
        if (badWho(m[3]) || badWho(m[6])) continue;
        if (out.timeout) { bad('duplicate', '「沒動就提醒」寫了兩次，一步只能有一行', [asCheck]); continue; }
        const hours = hoursOf(m[1], m[2]), then = m[4] ? hoursOf(m[4], m[5]) : 0;
        if (hours < 1 || hours > MAX.hours || (m[4] && (then < 1 || then > MAX.hours))) { bad('badCount', '時間要是 1 小時～30 天', [asCheck]); continue; }
        out.timeout = { lineId, hours, notify: whos(m[3])[0], ...(m[4] ? { then: { hours: then, who: whos(m[6])[0] } } : {}) };
      } else if ((m = RE.ask.exec(s)) || (m = RE.intake.exec(s))) {
        span('action');
        if (badWho(m[1])) continue;
        const type = s.startsWith('先問') ? 'ask' : 'intake', who = whos(m[1]);
        const ai = who.find(w => !hasHuman(w, ctx));
        if (ai) { bad('approveAi', `回答和確認只認人，${notHuman([ai], ctx)}`, [asCheck]); continue; }
        if (out.actions.some(a => a.type === type)) { bad('duplicate', type === 'ask' ? '「先問」一步只能有一行' : '「整理成需求」一步只能有一行', [asCheck]); continue; }
        if (type === 'ask' && m[2] && (Number(m[2]) < 1 || Number(m[2]) > 3)) { bad('badCount', '最多幾輪要是 1～3', [asCheck]); continue; }
        out.actions.push(type === 'ask' ? { id: lineId, lineId, type, who, mode: /或|or/.test(m[1].replace(/\u0001\d+\u0002/g, '')) || who.length < 2 ? 'any' : 'all', ...(m[2] ? { maxRounds: Number(m[2]) } : {}), restate: true, noAnswer: /照建議做/.test(s) ? 'assume' : 'wait' } : { id: lineId, lineId, type, confirm: who });
      } else { span('check'); later.push({ lineId, line, text, ms }); }
    }
    // 檢查項目誰判：點過標籤的照點的；沒點照行內的 @、有沒有人要同意、做的是人還是 AI
    const doerAi = out.assignees.some(w => isAi(w, ctx)), approvers = uniqWho(out.approve.flatMap(a => a.who));
    for (const { lineId, line, text, ms } of later) {
      const badOne = ms.find(x => x.problem);
      if (badOne && !line.judge) { out.problems.push({ lineId, code: badOne.problem, message: badOne.problem === 'unknownWho' ? `「${badOne.label}」不在這個專案，請重新挑人` : `「${badOne.label}」不只一位，請從清單挑一位`, fixes: [] }); continue; }
      const inline = uniqWho(ms.filter(x => x.who).map(x => x.who)), human = inline.filter(w => hasHuman(w, ctx)), ai = inline.filter(w => !hasHuman(w, ctx));
      let judge;
      const j = line.judge;
      if (j && ['human', 'ai', 'aiThenHuman', 'self'].includes(j.mode)) {
        judge = { mode: j.mode, ...(Array.isArray(j.ai) && j.ai.length ? { ai: j.ai } : {}), ...(Array.isArray(j.human) && j.human.length ? { human: j.human } : {}) };
        if (['human', 'aiThenHuman'].includes(j.mode) && !judge.human) judge.human = approvers.length ? approvers : [{ kind: 'lead' }];
      } else if (human.length && ai.length) judge = { mode: 'aiThenHuman', ai, human };
      else if (human.length) judge = { mode: 'human', human };
      else if (ai.length) judge = { mode: 'ai', ai };
      else if (approvers.length) judge = doerAi ? { mode: 'aiThenHuman', human: approvers } : { mode: 'human', human: approvers };
      else judge = { mode: doerAi ? 'ai' : 'self' };
      const none = (judge.human || []).find(w => !hasHuman(w, ctx));
      if (none) { out.problems.push({ lineId, code: 'approveAi', message: `最後勾只能是人；${notHuman([none], ctx)}，${isEmpty(none, ctx) ? '請換一個人勾' : `改成 @${nameOf(none, ctx)} 判，或換一個人勾`}`, fixes: [...(isEmpty(none, ctx) ? [] : [{ label: `改成 @${nameOf(none, ctx)} 判`, judge: { mode: 'ai', ai: [none] } }]), { label: '改成 @專案負責人 勾', judge: { ...judge, human: [{ kind: 'lead' }] } }] }); continue; }
      out.checks.push({ lineId, text: text.trim(), judge });
    }
    if (out.back && !out.approve.length && !out.checks.length && !out.spans.some(x => x.kind === 'approve')) out.problems.push({ lineId: out.back.lineId, code: 'backNoApprove', message: '有寫退回，但這步沒有人同意、也沒有檢查項目，退回不會用到', fixes: [{ label: '當成檢查項目', as: 'check' }] });
    return out;
  }

  // ---------- 給畫面的字 ----------
  // 角色跟人同名時，給人看的字要分得出來（打的字、refs 不加）：@UX（角色）、@UX（AI）
  const low = v => String(v || '').toLowerCase();
  function kindTag(w, ctx, en = false) {
    if (w?.kind === 'role') { const r = (ctx.roles || []).find(x => x.id === w.id), ns = [low(w.id), low(r?.name)]; return (ctx.people || []).some(p => ns.includes(low(p.name))) ? (en ? ' (role)' : '（角色）') : ''; }
    const p = w?.kind === 'person' && (ctx.people || []).find(x => x.id === w.id);
    return p && (ctx.roles || []).some(r => [low(r.id), low(r.name)].includes(low(p.name))) ? (p.kind === 'human' ? (en ? ' (person)' : '（人）') : en ? ' (AI)' : '（AI）') : '';
  }
  const at = (w, ctx) => '@' + nameOf(w, ctx) + (ctx.mark ? kindTag(w, ctx) : '');
  const list = (ws, ctx, sep = '、') => ws.map(w => at(w, ctx)).join(sep);
  const span = h => (h % 24 === 0 ? `${h / 24} 天` : `${h} 小時`);
  function judgeLabel(judge, ctx) {
    const h = judge.human?.length ? list(judge.human, ctx) : '';
    if (judge.mode === 'self') return '自己確認';
    if (judge.mode === 'ai') return judge.ai?.length ? `${list(judge.ai, ctx)} 判` : 'AI 判';
    if (judge.mode === 'aiThenHuman') return `${judge.ai?.length ? list(judge.ai, ctx) : 'AI'} 先判，${h} 勾`;
    return `${h} 勾`;
  }
  const approveText = (a, ctx) => (a.who.length === 1 && a.who[0].kind !== 'role' ? `${at(a.who[0], ctx)} 同意` : a.mode === 'all' ? `${list(a.who, ctx, ' 和 ')} 都同意` : a.mode === 'count' ? `${list(a.who, ctx)} ${a.count} 位同意` : a.who.length === 1 ? `${at(a.who[0], ctx)} 任一位同意` : `${list(a.who, ctx, ' 或 ')} 任一位同意`);
  const stepName = (id, ctx) => (id === 'prev' ? '前一步' : (ctx.steps || []).find(s => s.id === id)?.name || '（已刪掉的步驟）');
  const backText = (b, ctx) => `不同意就退回 ${stepName(b.to, ctx)}${b.max ? `，最多 ${b.max} 次` : ''}${b.escalate ? `，超過找 ${at(b.escalate, ctx)}` : ''}`;
  const timeoutText = (t, ctx) => `${span(t.hours)}沒動就提醒 ${at(t.notify, ctx)}${t.then ? `，再 ${span(t.then.hours)}找 ${at(t.then.who, ctx)}` : ''}`;
  const gateText = (g, ctx) => `要先等「${stepName(g.step, ctx)}」${g.fact === 'review' ? '審查通過' : '成功'}`;
  const WHEN = { always: '', major: '只有大改才走', minor: '只有小改才走', db: '動資料庫才走' };
  // 看流程用：每步攤開成幾段字
  function describe(p, ctx0) {
    const ctx = { ...ctx0, mark: true };
    return { who: p.assignees.length ? list(p.assignees, ctx) + ' 做' : '', when: WHEN[p.when] || '',
      rules: [...(p.need.length ? ['開始前要有 ' + p.need.map(x => x.label).join('、')] : []), ...p.actions.map(a => (a.type === 'ask' ? `先問 ${list(a.who, ctx)}` : `整理成需求，${list(a.confirm, ctx)} 確認後鎖版`)), ...(p.io.length ? ['要交 ' + p.io.map(x => x.label).join('、')] : []), ...(p.gates || []).map(g => gateText(g, ctx)), ...p.approve.map(a => approveText(a, ctx)), ...(p.back ? [backText(p.back, ctx) + (p.back.max ? (p.back.escalate ? '' : '，超過找 @專案負責人') : '（沒寫上限）')] : p.approve.length || p.checks.some(c => c.judge.mode !== 'self') ? ['不同意：退回前一步（沒寫上限）'] : [])],
      checks: p.checks.map(c => ({ lineId: c.lineId, text: c.text, judge: judgeLabel(c.judge, ctx) })), trouble: p.timeout ? [timeoutText(p.timeout, ctx)] : [] };
  }
  // 每一行右邊的標籤
  function tagOf(p, lineId, ctx) {
    const problem = p.problems.find(x => x.lineId === lineId);
    if (problem) return { kind: 'problem', text: '要你看一下', message: problem.message, fixes: problem.fixes };
    const kind = p.spans.find(x => x.lineId === lineId)?.kind;
    if (!kind) return null;
    if (kind === 'check') { const c = p.checks.find(x => x.lineId === lineId); return { kind, text: '檢查項目 · ' + (c ? judgeLabel(c.judge, ctx) : ''), judge: c?.judge }; }
    const note = p.warnings.find(x => x.lineId === lineId)?.message;
    return { kind, text: { who: p.spans.find(x => x.lineId === lineId).when ? '誰做 · 什麼時候' : '誰做', when: '什麼時候走', need: '🔒 開始前', io: '🔒 要交', approve: '🔒 同意', gate: '🔒 要先符合', back: '🔒 退回', timeout: '出狀況時', action: '做法' }[kind], ...(note ? { message: note } : {}) };
  }

  // 一條規則 → 一行字（流程設定畫面改規則用，跟 toText 同一套寫法）
  const refsOf = (ws, ctx) => ws.map(w => ({ label: at(w, ctx), kind: w.kind, ...(w.id ? { id: w.id } : {}) }));
  function line(k, v, ctx) {
    const mk = (text, ws = []) => ({ text: text.slice(0, MAX.text), ...(ws.length ? { refs: refsOf(ws, ctx) } : {}) });
    switch (k) {
      case 'skills': return mk(skillText(v));
      case 'who': return mk(list(v, ctx) + ' 做', v);
      case 'when': return mk(WHEN[v]);
      case 'need': return mk('開始前要有 ' + v.join('、'));
      case 'give': return mk('要交 ' + v);
      case 'ask': return mk(`先問 ${list(v.who, ctx, v.mode === 'all' ? '和' : '或')}${v.maxRounds ? `，最多 ${v.maxRounds} 輪` : ''}${v.noAnswer === 'assume' ? '，沒人答就照建議做' : ''}`, v.who);
      case 'intake': return mk(`整理成需求，${list(v.confirm, ctx)} 確認後鎖版`, v.confirm);
      case 'approve': return mk(approveText(v, ctx), v.who);
      case 'gate': return mk(gateText(v, ctx));
      case 'back': return mk(backText(v, ctx), v.escalate ? [v.escalate] : []);
      case 'timeout': return mk(timeoutText(v, ctx), [v.notify, ...(v.then ? [v.then.who] : [])]);
    }
  }

  // 積木格式（550 v2 步驟、546 actions）→ 打的字；轉不出來的（例：要審查）放 rest，呼叫的人自己決定怎麼辦
  function toText(step, ctx, newId) {
    const lines = [], rest = [], mk = newId || (() => 'l' + (lines.length + 1));
    const add = (text, ws = [], extra = {}) => lines.push({ id: mk(), text: text.slice(0, MAX.text), ...(ws.length ? { refs: refsOf(ws, ctx) } : {}), ...extra });
    if (step.skills?.length) add(skillText(step.skills));
    const owners = step.assignees?.length ? step.assignees : step.assignee ? [step.assignee] : [];
    if (owners.length) add(list(owners, ctx) + ' 做', owners);
    if (WHEN[step.when]) add(WHEN[step.when]);
    const items = c => c.items.map(i => (i.key === 'written' ? i.label : ITEMS[i.key] || i.label)).join('、');
    for (const c of step.conditions?.before || []) if (c.type === 'require') add('開始前要有 ' + items(c));
    for (const a of step.actions || []) { if (a.type === 'ask') add(line('ask', a, ctx).text, a.who); else if (a.type === 'intake') add(`整理成需求，${list(a.confirm, ctx)} 確認後鎖版`, a.confirm); }
    let back = null;
    for (const c of step.conditions?.pass || []) {
      if (c.type === 'gate') add(gateText(c, ctx));
      else if (c.type === 'check') add('要交 ' + items(c));
      else if (c.type === 'judge') add(c.text, [], { as: 'check', judge: c.judge });
      else if (c.type === 'approve') { add(approveText(c, ctx), c.who); back ||= c.back; } else if (c.type === 'review') { rest.push(c); back ||= c.back; }
    }
    if (back) add(backText(back, ctx), back.escalate ? [back.escalate] : []);
    const t = step.conditions?.trouble?.timeout;
    if (t) { const notify = t.notify || { kind: 'lead' }, tt = { hours: t.hours || { '4h': 4, '12h': 12, '1d': 24, '3d': 72 }[t.after] || 24, notify, ...(t.then ? { then: t.then } : {}) }; add(timeoutText(tt, ctx), [notify, ...(t.then ? [t.then.who] : [])]); }
    return { lines, rest };
  }

  // 解析結果（public/flow-text.js 的 parse）→ 步驟欄位。條件 id＝那一行的 id；兩樣「要交」寫在同一行算同一個條件
  function compile(parsed) {
    const group = list => [...list.reduce((m, { lineId, key, label }) => m.set(lineId, [...(m.get(lineId) || []), { key, ...(label ? { label } : {}) }]), new Map())];
    const back = parsed.back ? { to: parsed.back.to, max: parsed.back.max ?? null, ...(parsed.back.escalate ? { escalate: parsed.back.escalate } : {}) } : { to: 'prev', max: null };
    return {
      assignees: parsed.assignees, when: parsed.when,
      skills: (parsed.skills || []).map(({ name, version }) => ({ name, version })),
      actions: parsed.actions.map(({ lineId, ...a }) => a),
      conditions: {
        before: group(parsed.need).map(([id, items]) => ({ id, type: 'require', items, onMissing: 'block' })),
        pass: [...(parsed.gates || []).map(g => ({ id: g.lineId, type: 'gate', fact: g.fact, step: g.step })), ...group(parsed.io).map(([id, items]) => ({ id, type: 'check', items, onMissing: 'block' })),
          ...parsed.checks.map(c => ({ id: c.lineId, type: 'judge', text: c.text, judge: c.judge })),
          ...parsed.approve.map(a => ({ id: a.lineId, type: 'approve', who: a.who, mode: a.mode, ...(a.count ? { count: a.count } : {}) }))],
        back, // 整步共用一個退回設定與次數（不同意、不符合都算）
        ...(parsed.timeout ? { trouble: { timeout: { hours: parsed.timeout.hours, ...(parsed.timeout.notify ? { notify: parsed.timeout.notify } : {}), ...(parsed.timeout.then ? { then: parsed.timeout.then } : {}) } } } : {}),
      },
    };
  }

  globalThis.AigileFlowText = { compile, line, parse, describe, tagOf, judgeLabel, toText, mentions, nameOf, kindTag, MAX, ITEMS };
})();
