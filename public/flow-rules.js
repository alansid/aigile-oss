// 流程執行規則，畫面（設定、試跑、卡片）和伺服器同一份，兩邊算的才會一樣。純函式：不碰 DOM、不打 API、不存東西
// 瀏覽器用 <script> 載入、伺服器用 import '../public/flow-rules.js'（globalThis.AigileFlowRules）
// 吃存檔後的步驟（version 2：when、dependsOn、conditions）；舊格式步驟當成每張卡都走
(() => {
  const isV2 = s => s?.version === 2;
  const PROTECT = new Set(['commit', 'pushMain', 'migrate', 'deploy']);
  const NO_HUMAN_MAX = 2; // 沒有人同意的步驟沒寫上限時，退回幾次就停住找人
  const DEFAULT_BACK = { to: 'prev', max: 2 };
  const BACK_LINE = /^(?:(?:不同意|不符合)就)?退回/;
  const SIZES = ['major', 'minor'].flatMap(size => [false, true].map(touchesDb => ({ size, touchesDb })));
  const ITEM = { sha: '版本（SHA）', diff: '程式比較', tests: '測試報告', req: '確認過的需求', spec: '規格文件', link: '連結' };

  // 這張卡走不走這一步
  const runs = size => s => !isV2(s) || ({ always: true, major: size.size === 'major', minor: size.size === 'minor', db: !!size.touchesDb })[s.when || 'always'];
  // 圖：前置（含間接）、後面
  function ancestors(flow, id) {
    const byId = new Map(flow.steps.map(s => [s.id, s])), out = new Set();
    const walk = k => { for (const d of byId.get(k)?.dependsOn || []) if (!out.has(d)) { out.add(d); walk(d); } };
    walk(id);
    return out;
  }
  const descendants = (flow, id) => new Set(flow.steps.filter(s => ancestors(flow, s.id).has(id)).map(s => s.id));
  // 決策點：線（dependsOn）從決策點出來的，via 寫是哪幾個答案走的
  const isDecision = s => s?.kind === 'decision';
  // 每一步現在算什麼：dead（沒選這條）、skip（這種卡不走，前面都過了）、wait（還沒輪到）、open（可以做）、done
  // choice：{ 決策點 id: 選的答案 id }；closed(id)：這一步做完（或跳過）沒；size：大改小改
  // 一條線：前面那步死了＝死；決策點沒選完＝等；選的不是這條＝死；都死才算死，有一條在等就等
  function pathState(flow, { choice = {}, closed = () => false, size = { size: 'major', touchesDb: false } } = {}) {
    const byId = new Map(flow.steps.map(s => [s.id, s])), out = new Map(), walks = runs(size), busy = new Set();
    const get = id => {
      if (out.has(id)) return out.get(id);
      if (busy.has(id)) return 'wait';
      busy.add(id);
      const s = byId.get(id), edges = (s.dependsOn || []).filter(d => byId.has(d)).map(d => {
        const st = get(d), from = byId.get(d);
        if (st === 'dead') return 'dead';
        if (st === 'wait' || st === 'open') return 'wait';
        if (!isDecision(from) || st === 'skip') return 'live';
        return (s.via?.[d] || []).includes(choice[d]) ? 'live' : 'dead';
      });
      const v = edges.length && edges.every(e => e === 'dead') ? 'dead' : edges.includes('wait') ? 'wait' : !walks(s) ? 'skip'
        : (isDecision(s) ? !!choice[id] && s.decision?.options?.some(o => o.id === choice[id]) : closed(id)) ? 'done' : 'open';
      out.set(id, v);
      return v;
    };
    flow.steps.forEach(s => get(s.id));
    return out;
  }
  // 要走到某一步，沿路每個決策點得選哪個答案（挑一條路：現在就通的優先）。回 { 決策點 id: 答案 id }
  function routeTo(flow, id, choice = {}, size) {
    const byId = new Map(flow.steps.map(s => [s.id, s])), now = pathState(flow, { choice, closed: () => true, ...(size ? { size } : {}) }), out = {};
    let cur = byId.get(id);
    while (cur) {
      const deps = (cur.dependsOn || []).filter(d => byId.has(d));
      if (!deps.length) break;
      const alive = d => now.get(d) !== 'dead';
      const from = deps.find(d => alive(d) && (!isDecision(byId.get(d)) || (cur.via?.[d] || []).includes(choice[d]))) || deps.find(alive) || deps[0];
      const ok = isDecision(byId.get(from)) ? cur.via?.[from] || [] : [];
      if (ok.length) out[from] = ok.includes(choice[from]) ? choice[from] : ok[0];
      cur = byId.get(from);
    }
    return out;
  }
  // 最近的前一步（照 dependsOn 一層一層往前；同層照流程排列由後往前）
  function nearestBefore(flow, id, ok) {
    const byId = new Map(flow.steps.map(s => [s.id, s])), order = flow.steps.map(s => s.id);
    let layer = [...(byId.get(id)?.dependsOn || [])];
    const seen = new Set();
    while (layer.length) {
      layer.sort((a, b) => order.indexOf(b) - order.indexOf(a));
      const hit = layer.find(x => byId.has(x) && ok(x));
      if (hit) return hit;
      layer.forEach(x => seen.add(x));
      layer = [...new Set(layer.flatMap(x => byId.get(x)?.dependsOn || []))].filter(x => !seen.has(x));
    }
    return null;
  }
  // 退回到哪：指定的被刪掉＝前一步；這張卡不走＝往前找上一個會走的；寫到後面的步驟或都找不到＝本步重做
  // 「前一步」是好幾步同時做：那幾步都退（tos）；前面那步已經含在另一步的前面就只算後面那步
  // 回 { to, tos, note, range }；to＝tos 的第一個；range＝要作廢重來的步驟：退到的那步和它後面的全部（旁邊同時走的那條也是看舊的那版，一起重做；還沒開始的不受影響）
  function prevSteps(flow, id, ok) {
    const byId = new Map(flow.steps.map(s => [s.id, s])), order = flow.steps.map(s => s.id), near = (byId.get(id)?.dependsOn || []).filter(d => byId.has(d)).map(d => (ok(d) ? d : nearestBefore(flow, d, ok))).filter(Boolean);
    const set = [...new Set(near)];
    return set.filter(x => !set.some(y => y !== x && ancestors(flow, y).has(x))).sort((a, b) => order.indexOf(a) - order.indexOf(b));
  }
  function backTarget(flow, stepId, back, walks) {
    const byId = new Map(flow.steps.map(s => [s.id, s])), up = ancestors(flow, stepId), go = id => walks(byId.get(id));
    const want = back?.to && back.to !== 'prev' && byId.has(back.to) ? back.to : null;
    let to, tos = [], note = '';
    if (!want) {
      tos = prevSteps(flow, stepId, go);
      to = tos[0];
      if (back?.to && back.to !== 'prev') note = `原本要退回的步驟已經刪掉，改退到${to ? '「' + tos.map(x => byId.get(x).name).join('、') + '」' : '這一步'}`;
    } else if (want === stepId) to = stepId;
    else if (!up.has(want)) note = `「${byId.get(want).name}」在後面，改成這一步重做`;
    else {
      to = go(want) ? want : nearestBefore(flow, want, go);
      if (to !== want) note = `「${byId.get(want).name}」這張卡不走，改退到${to ? '「' + byId.get(to).name + '」' : '這一步'}`;
    }
    to = to || stepId;
    if (!tos.length) tos = [to];
    const again = new Set(tos.flatMap(x => [x, ...descendants(flow, x)]));
    return { to, tos, note, range: flow.steps.map(s => s.id).filter(id => id === stepId || again.has(id)) };
  }
  // 這一步有沒有人同意（平台保護要人同意也算；檢查不算）
  const hasApproval = s => !!s?.conditions?.pass?.some(c => c.type === 'approve') || (PROTECT.has(s?.action) && !!s?.approval?.required);
  // 這一步實際用的退回設定（整步共用；沒寫整步的照那一關自己的）：沒有人同意又沒寫上限＝2 次，有人同意沒寫就不限（max: null）
  function backOf(s, cond = null) {
    const b = s?.conditions?.back;
    if (!b) return { ...DEFAULT_BACK, ...(cond?.back || {}) };
    const human = hasApproval(s);
    // 沒有人同意、也沒寫退回哪一步：判不過的是這步交的東西，這步自己重做（存的是 prev，看打的字才知道有沒有寫）
    const own = !human && b.to === 'prev' && s.text && !(s.text.lines || []).some(l => l.as !== 'check' && BACK_LINE.test(String(l.text || '').trim()));
    return { ...b, ...(own ? { to: s.id } : {}), max: b.max ?? (human ? null : NO_HUMAN_MAX) };
  }
  // 再給一次：上限加 1，次數接著算
  const limitOf = (max, retries = 0) => (max === null || max === undefined ? null : max + retries);

  // 審核單：同一個人（比真正的人）的檢查和同意合一張。conditions＝卡片上這一步的 conditions（伺服器回的形狀）
  // checks＝我要勾的條件、approve＝我要按的同意（沒有就 null）、waitOthers＝別人的檢查或前面的關卡還沒完
  function sheetOf(conditions, meId) {
    const list = conditions || [], has = (people, id) => (people || []).some(p => p.participantId === id), passed = x => x.state === 'passed' || x.state === 'released';
    const gate = list.filter(x => !['require', 'protect'].includes(x.type));
    const mine = gate.filter(x => x.type === 'judge' && !passed(x) && (x.canJudge === true ? x.turn !== 'ai' && x.mode !== 'self' : x.turn === 'human' && x.open && has(x.judges?.human, meId)));
    const ok = gate.find(x => x.type === 'approve' && x.state === 'waiting' && has(x.eligible, meId) && !has(x.by, meId)) || null;
    const before = ok ? gate.slice(0, gate.indexOf(ok)) : gate;
    const waitOthers = before.some(x => !passed(x) && !mine.includes(x)) || list.some(x => x.type === 'require' && x.state === 'missing');
    return { checks: mine.map(x => x.id), approve: ok ? ok.id : null, waitOthers };
  }

  // 每一種走法（大改小改、動不動資料庫、每個答案）；太多就只看前 limit 種
  function scenarios(flow, limit = 600) {
    const out = [], decs = flow.steps.filter(s => s.kind === 'decision');
    let cut = false;
    for (const size of SIZES) {
      const todo = [{}];
      while (todo.length) {
        if (out.length >= limit) { cut = true; break; }
        const choice = todo.pop(), m = pathState(flow, { choice, closed: () => true, size }), d = decs.find(x => m.get(x.id) === 'open');
        if (d) for (const o of [...(d.decision?.options || [])].reverse()) todo.push({ ...choice, [d.id]: o.id });
        else out.push({ size, choice, on: new Set(flow.steps.filter(x => m.get(x.id) === 'done').map(x => x.id)) });
      }
    }
    return { list: out, cut };
  }

  // 提醒（不擋存檔）：前面沒有步驟會交、交的那步不是這些卡都會走、退回沒上限、退回到後面、退回到有些卡不走的步驟
  function health(flow, { paths = false } = {}) {
    const decs = flow.steps.filter(s => s.kind === 'decision'), sc = !decs.length ? { list: SIZES.map(size => ({ size, choice: {}, on: new Set(flow.steps.filter(runs(size)).map(s => s.id)) })) } : paths ? scenarios(flow) : null; // 走每一種答案只在畫面上算
    const out = [], byId = new Map(flow.steps.map(s => [s.id, s])), name = id => byId.get(id)?.name || id;
    const gives = (s, item) => item.key === 'written' ? isV2(s) && s.conditions.pass.some(c => c.type === 'check' && c.items.some(i => i.key === 'written' && i.label === item.label))
      : (isV2(s) && s.conditions.pass.some(c => c.type === 'check' && c.items.some(i => i.key === item.key)))
        || (item.key === 'req' && isV2(s) && s.actions?.some(a => a.type === 'intake' || a.restate))
        || (item.key === 'sha' && (s.completion === 'shaReported' || s.action === 'commit')) || (item.key === 'diff' && s.completion === 'diffUploaded');
    if (sc?.cut) out.push({ code: 'pathsLimited', message: `走法太多，只看了 ${sc.list.length} 種；沒看到的不代表沒問題` });
    // 哪一種走法會出事，要講得出來
    const ans = (c, s) => { const up = ancestors(flow, s.id); return decs.filter(d => up.has(d.id) && c.choice[d.id] !== undefined).map(d => `「${d.name}」選${d.decision.options.find(o => o.id === c.choice[d.id])?.label || '？'}`).join('、'); };
    const say = (bad, mine, s) => { const c = bad[0], a = ans(c, s), same = mine.filter(x => ans(x, s) === a).every(x => bad.includes(x)); return [a, same ? '' : `${c.size.size === 'major' ? '大改' : '小改'}${c.size.touchesDb ? '、動資料庫' : '、沒動資料庫'}`].filter(Boolean).join('、'); };
    const of = s => (sc ? sc.list.filter(c => c.on.has(s.id)) : []);
    for (const s of flow.steps.filter(isV2)) {
      const mine = of(s);
      if (sc && decs.length && !mine.length && !sc.cut) out.push({ code: 'unreachable', stepId: s.id, message: `「${s.name}」不管怎麼選都走不到` });
      if (s.kind === 'decision') {
        const used = o => flow.steps.some(x => x.via?.[s.id]?.includes(o.id));
        const heads = (s.decision?.options || []).map(o => flow.steps.filter(x => x.via?.[s.id]?.includes(o.id)).map(x => x.id).join());
        if (!(s.decision?.options || []).some(o => o.end) && heads.length > 1 && heads.every(h => h === heads[0])) out.push({ code: 'sameAnswers', stepId: s.id, rid: 'opts', message: `決策點「${s.name}」每個答案都直接往下，選哪個都一樣` });
        continue;
      }
      const up = [...ancestors(flow, s.id)].map(id => byId.get(id)).filter(Boolean);
      for (const c of s.conditions.before) for (const item of c.items) {
        if (item.key === 'written' && !s.text) continue; // 舊的卡片式設定，自己寫的項目不對名稱
        const label = item.key === 'written' ? item.label : ITEM[item.key], src = up.filter(x => gives(x, item)), at = { stepId: s.id, conditionId: c.id, key: item.key };
        const side = src.length ? null : flow.steps.find(x => x.id !== s.id && gives(x, item)); // 同時做或後面的那步交的
        if (!src.length) out.push({ code: 'requireNoSource', ...at, label, ...(side ? { sideId: side.id } : {}), message: side ? `「${s.name}」開始前要有「${label}」，但交它的「${side.name}」不在它前面（同時做的等不到）` : `「${s.name}」開始前要有「${label}」，但前面沒有步驟會交出` });
        else { const bad = mine.filter(c => !src.some(x => c.on.has(x.id))); if (bad.length) out.push({ code: 'requireConditionalSource', ...at, message: decs.length ? `「${s.name}」開始前要有「${label}」，但${say(bad, mine, s)}的卡不會走「${src.map(x => x.name).join('、')}」，會卡住` : `「${s.name}」開始前要有「${label}」，但「${src.map(x => x.name).join('、')}」不是這些卡都會走，會卡住` }); }
      }
      const gates = s.conditions.pass.filter(c => ['judge', 'review', 'approve'].includes(c.type));
      const shared = s.conditions.back && gates.length ? [{ back: backOf(s), conditionId: (gates.find(c => c.type === 'approve') || gates[0]).id }] : [];
      for (const { back, conditionId } of shared.length ? shared : s.conditions.back ? [] : s.conditions.pass.filter(c => c.back).map(c => ({ back: c.back, conditionId: c.id }))) {
        const at = { stepId: s.id, conditionId };
        const to = back.to === 'prev' ? null : byId.get(back.to);
        if (to && to.id !== s.id && !ancestors(flow, s.id).has(to.id)) { out.push({ code: 'backToLater', ...at, message: `「${s.name}」退回到後面的「${to.name}」，執行時會改成這一步重做` }); continue; }
        const direct = to ? [to] : (s.dependsOn || []).map(id => byId.get(id)).filter(Boolean);
        const miss = direct.find(t => t.kind !== 'decision' && mine.some(c => !c.on.has(t.id) && (to || !direct.some(y => c.on.has(y.id)))));
        if (miss && decs.length) { const bad = mine.filter(c => !c.on.has(miss.id)); out.push({ code: 'backToConditional', ...at, message: `「${s.name}」退回的「${name(miss.id)}」，${say(bad, mine, s)}的卡不走，那時會退到它前面會走的地方` }); } else if (miss) out.push({ code: 'backToConditional', ...at, message: `「${s.name}」退回的「${name(miss.id)}」有些卡不走，那些卡會退到更前面會走的步驟` });
      }
    }
    return out;
  }

  globalThis.AigileFlowRules = { isDecision, pathState, routeTo, scenarios, SIZES, DEFAULT_BACK, NO_HUMAN_MAX, PROTECT, runs, ancestors, descendants, backTarget, hasApproval, backOf, limitOf, sheetOf, health };
})();
