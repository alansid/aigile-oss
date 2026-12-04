// 流程的排法：一串由左到右；裡面可以有「同時做」和「決策點」，決策點每個答案自己一串，走完接回後面或結束。純函式
// 存的是每一步的前置線（dependsOn＋屬於哪一題的哪個答案），這裡把線排回一棵樹；排不成（交叉的前置）回 null
// 線＝{ id, opt }：id＝前置步驟；opt＝前置是決策點時哪個答案（不是就 null）
// 樹＝[項目]；項目＝步驟 | { par: [串, 串…] }；決策點步驟帶 opts: [{ id, seq, end, … }]
(() => {
  const key = e => e.id + '\u0001' + (e.opt || '');
  const sameSet = (a, b) => a.length === b.length && a.every(x => b.includes(x));
  const flat = seq => seq.flatMap(x => (x.par ? x.par.flatMap(flat) : x.opts ? [x, ...x.opts.flatMap(o => flat(o.seq))] : [x]));

  // 一步的前置有哪些（含間接）
  function ancestors(steps, edgesOf, id) {
    const by = new Map(steps.map(s => [s.id, s])), out = new Set(), walk = k => { for (const e of by.has(k) ? edgesOf(by.get(k)) : []) if (by.has(e.id) && !out.has(e.id)) { out.add(e.id); walk(e.id); } };
    walk(id);
    return out;
  }
  // 拿掉多寫的前置（已經隔著別步在前面的）；帶答案的線不動
  function direct(steps, edgesOf, s) {
    const list = edgesOf(s).filter(e => steps.some(x => x.id === e.id));
    return list.filter(e => e.opt || !list.some(o => o !== e && o.id !== e.id && ancestors(steps, edgesOf, o.id).has(e.id)));
  }
  // steps：步驟（有 opts 的是決策點）；edgesOf(s) 回線
  function parse(steps, edgesOf) {
    const need = new Map(steps.map(s => [s.id, direct(steps, edgesOf, s).map(key)])), left = new Set(steps.map(s => s.id));
    const heads = entry => steps.filter(s => left.has(s.id) && sameSet(need.get(s.id), entry));
    function run(entry, first) { // 回 { seq, exits }；entry＝上一個東西留下的線
      const seq = [];
      for (;;) {
        const hs = first ? [first] : entry ? heads(entry) : [];
        first = null;
        if (!hs.length) return { seq, exits: entry };
        hs.forEach(h => left.delete(h.id));
        if (hs.length === 1) { const s = hs[0]; seq.push(s); entry = after(s); } else {
          const lanes = hs.map(h => { left.add(h.id); left.delete(h.id); return run(null, h); });
          seq.push({ par: lanes.map(l => l.seq) });
          entry = lanes.some(l => l.exits === null) ? null : lanes.flatMap(l => l.exits);
        }
        if (!entry) return { seq, exits: null };
      }
    }
    function after(s) {
      if (!s.opts) return [key({ id: s.id })];
      const out = [];
      for (const o of s.opts) { const r = run([key({ id: s.id, opt: o.id })]); o.seq = r.seq; if (!o.end) out.push(...(r.exits || [])); }
      return out.length ? out : null;
    }
    for (const s of steps) if (s.opts) for (const o of s.opts) o.seq = [];
    const root = run([]).seq;
    return left.size ? null : root;
  }
  // 整理：空的排拿掉、只剩一排的「同時做」攤平
  function norm(seq) {
    for (let i = 0; i < seq.length; i++) {
      const x = seq[i];
      if (x.par) { x.par.forEach(norm); x.par = x.par.filter(l => l.length); if (x.par.length < 2) { seq.splice(i, 1, ...(x.par[0] || [])); i--; } } else if (x.opts) x.opts.forEach(o => norm(o.seq));
    }
    return seq;
  }
  // 樹 → 步驟順序、每步的線、在哪一串（seq、在哪個同時做、哪個決策點的哪個答案）
  function layout(root) {
    const steps = [], edges = new Map(), loc = new Map(), seqs = [];
    const go = (seq, entry, c) => {
      seqs.push(seq);
      for (const x of seq) {
        if (x.par) { const en = entry; entry = x.par.flatMap(l => go(l, en, { ...c, par: x, inPar: true })); continue; }
        steps.push(x); edges.set(x.id, entry); loc.set(x.id, { seq, ...c });
        if (x.opts) {
          const ex = [];
          for (const o of x.opts) { if (c.inPar) o.end = false; o.exits = go(o.seq, [{ id: x.id, opt: o.id }], { inPar: c.inPar, dec: x, opt: o }); if (!o.end) ex.push(...o.exits); }
          entry = ex;
        } else entry = [{ id: x.id }];
      }
      return entry;
    };
    go(norm(root), [], {});
    return { steps, edges, loc, seqs };
  }
  // 交叉的前置：照最長的路分欄
  function columns(steps, edgesOf) {
    const memo = new Map(), by = new Map(steps.map(s => [s.id, s]));
    const depth = (id, seen) => { if (memo.has(id)) return memo.get(id); if (seen.has(id)) return 0; const d = Math.max(0, ...edgesOf(by.get(id)).filter(e => by.has(e.id)).map(e => depth(e.id, new Set([...seen, id])) + 1)); memo.set(id, d); return d; };
    const out = [];
    for (const s of steps) (out[depth(s.id, new Set())] ||= []).push(s);
    return out;
  }
  globalThis.AigileFlowTree = { parse, layout, norm, flat, direct, ancestors, columns, key };
})();
