// 內建的新版流程範本（開發流程完整／快速、部屬流程）與「從其他專案複製」。
// 只產生草稿（流程陣列），存檔仍走 PUT /api/projects/:id/workflow，驗證、版本與通知都跟手改一樣。
// 誰做用角色：這個專案沒有的角色會換成替代角色並寫在 notes 裡，畫面提示；決策點與要人確認的用專案負責人。
import { randomUUID } from 'node:crypto';

export const FLOW_TEMPLATE_IDS = ['dev-full', 'dev-quick', 'deploy'];
const NAMES = {
  'dev-full': { zh: '開發流程（完整）', en: 'Development flow (Full)' },
  'dev-quick': { zh: '開發流程（快速）', en: 'Development flow (Quick)' },
  deploy: { zh: '部屬流程（平台＋開源）', en: 'Deploy flow (Platform + OSS)' },
};
const FALLBACK = { REL: ['SRE', 'PG'] };
const noApproval = { required: false, count: 1, allowAuthor: true, eligibleIds: [] };
const humanApproval = { required: true, count: 1, allowAuthor: true, eligibleIds: [] };

export function templateName(id, lang = 'zh') {
  return NAMES[id]?.[lang === 'en' ? 'en' : 'zh'] || id;
}

// roles＝這個專案有的角色（Set）；lang＝'en' 時步驟、選項、檢查文字用英文（存下去就是那個語言，之後自己改）；回傳 { id, name, flows, notes }
export function buildTemplate(id, { roles, newId = randomUUID, lang = 'zh' } = {}) {
  const T = (zh, en) => (lang === 'en' ? en : zh);
  const has = role => !roles || roles.has(role);
  const notes = [];
  const role = want => {
    if (has(want)) return { kind: 'role', id: want };
    const use = (FALLBACK[want] || ['PG']).find(has) || 'PG';
    if (!notes.some(n => n.role === want)) notes.push({ role: want, use });
    return { kind: 'role', id: use };
  };
  const lead = { kind: 'lead' };
  const step = (sid, name, action, deps, extra = {}) => ({
    id: sid, name, action, scope: 'card', version: 2, when: 'always', completion: 'manual', skipWhen: 'never',
    dependsOn: deps, assignee: extra.assignee || role('PG'), approval: extra.approval || noApproval,
    conditions: { before: [], pass: extra.pass || [], back: { to: 'prev', max: null } }, ...(extra.rest || {}),
  });
  const check = (cid, ...items) => ({ id: cid, type: 'check', items, onMissing: 'block' });
  const judge = (cid, text) => ({ id: cid, type: 'judge', text, judge: { mode: 'ai' } });
  const decision = (sid, name, deps, options, via) => ({
    ...step(sid, name, 'custom', deps, { assignee: role('PO') }), kind: 'decision', conditions: { before: [], pass: [] },
    decision: { who: [lead], options: options.map(([oid, label]) => ({ id: oid, label, end: false })) }, ...(via ? { via } : {}),
  });
  const flow = (fid, name, steps, extra = {}) => ({ id: fid, name, emergency: false, isDefault: false, cardTypes: [], steps, ...extra });
  const name = templateName(id, lang);
  const tests = { key: 'tests', label: T('測試結果', 'Test results') };

  let flows;
  if (id === 'dev-quick') {
    flows = [flow(newId(), name, [
      step('dev', T('開發', 'Develop'), 'develop', [], { pass: [check('c1', tests)] }),
      step('commit', T('提交', 'Commit'), 'commit', ['dev'], { approval: humanApproval, pass: [check('c1', { key: 'sha' }, { key: 'diff' })] }),
    ], { isDefault: true })];
  } else if (id === 'dev-full') {
    flows = [flow(newId(), name, [
      step('confirm', T('需求確認', 'Confirm requirement'), 'custom', [], { assignee: role('PO'), pass: [check('c1', { key: 'req' })] }),
      step('lock', T('鎖版', 'Lock'), 'custom', ['confirm'], { assignee: role('PO'), rest: { actions: [{ id: 'a1', type: 'intake', confirm: [lead] }] } }),
      decision('ui', T('有畫面嗎？', 'Does it have a screen?'), ['lock'], [['o1', T('有畫面', 'Has a screen')], ['o2', T('沒有畫面', 'No screen')]]),
      decision('bug', T('是否為顯示 BUG？', 'Is it a display bug?'), ['ui'], [['o1', T('顯示 BUG', 'Display bug')], ['o2', T('需要設計', 'Needs design')]], { ui: ['o1'] }),
      step('design', T('UX 設計', 'UX design'), 'custom', ['bug'], { assignee: role('UX'), pass: [check('c1', { key: 'written', label: T('設計稿', 'Design') })], rest: { via: { bug: ['o2'] } } }),
      step('design-ok', T('設計確認', 'Confirm design'), 'custom', ['design'], { assignee: role('PO') }),
      step('dev-ui', T('開發（有畫面）', 'Develop (with screen)'), 'develop', ['bug', 'design-ok'], {
        pass: [check('c1', { key: 'written', label: T('改前改後截圖', 'Before and after screenshots') }), judge('c2', T('自己對過設計稿、1280 不跑版', 'Checked against the design; no layout break at 1280'))], rest: { via: { bug: ['o1'] } } }),
      step('dev-plain', T('開發（無畫面）', 'Develop (no screen)'), 'develop', ['ui'], { pass: [check('c1', tests)], rest: { via: { ui: ['o2'] } } }),
      step('commit', T('提交', 'Commit'), 'commit', ['dev-ui', 'dev-plain'], { approval: humanApproval, pass: [check('c1', { key: 'sha' }, { key: 'diff' })] }),
    ], { isDefault: true })];
  } else if (id === 'deploy') {
    const rel = role('REL');
    flows = [flow(newId(), name, [
      step('test', T('整合測試', 'Integration test'), 'custom', [], { assignee: rel, pass: [check('c1', { key: 'written', label: T('測試報告', 'Test report') }), judge('c2', T('列出這批的卡號與 commit', 'List the cards and commits in this batch'))] }),
      step('push', T('推主分支', 'Push main'), 'pushMain', ['test'], { assignee: rel, approval: humanApproval, pass: [check('c1', { key: 'sha' })] }),
      step('ci', T('CI 全綠', 'CI is green'), 'custom', ['push'], { assignee: rel, pass: [check('c1', { key: 'link' }), judge('c2', T('CI 全部平台都綠', 'CI is green on every platform'))] }),
      step('migrate', T('資料庫遷移', 'Database migration'), 'migrate', ['ci'], { assignee: rel, approval: humanApproval, rest: { when: 'db' }, pass: [check('c1', { key: 'sha' }), judge('c2', T('遷移前先備份正式庫', 'Back up production before migrating'))] }),
      step('deploy', T('部署', 'Deploy'), 'deploy', ['migrate'], { assignee: rel, approval: humanApproval, pass: [check('c1', { key: 'sha' }), judge('c2', T('部署的版本等於推上主分支的那筆', 'The deployed version equals the one pushed to main')), judge('c3', T('部署後健康檢查正常', 'Health check is fine after deploying'))] }),
    ])];
  } else return null;
  return { id, name, flows, notes };
}

// 一次套好幾個範本（新專案精靈、換範本）：開發流程做完接部屬流程；回傳 { flows, notes }
export function buildSet(ids, options = {}) {
  const picked = [...new Set(ids)].map(id => buildTemplate(id, options)).filter(Boolean);
  const dev = picked.find(t => t.id.startsWith('dev-')), deploy = picked.find(t => t.id === 'deploy');
  if (dev && deploy) dev.flows[0].after = { title: '{來源卡標題}', flowId: deploy.flows[0].id };
  const flows = picked.flatMap(t => t.flows);
  if (flows.length && !flows.some(f => f.isDefault)) flows[0].isDefault = true;
  const notes = picked.flatMap(t => t.notes).filter((n, i, all) => all.findIndex(m => m.role === n.role) === i);
  return { flows, notes };
}

// 其他專案的流程複製成草稿：新流程 id；人（person）的負責換成他在原專案的角色（沒有就用 PG）；
// 決策點與要人點頭的人換成專案負責人；連線、腳本、通知、AI 直接選這些跟專案綁死的設定拿掉
export function copyFlows(flows, { roleOf, roles, newId = randomUUID } = {}) {
  const notes = [];
  const owner = o => {
    if (o?.kind === 'role' && (!roles || roles.has(o.id))) return o;
    const want = o?.kind === 'role' ? o.id : roleOf?.(o?.id) || 'PG';
    const use = !roles || roles.has(want) ? want : 'PG';
    if (o?.kind === 'role' && !notes.some(n => n.role === o.id)) notes.push({ role: o.id, use });
    return { kind: 'role', id: use };
  };
  const people = list => (list || []).map(() => ({ kind: 'lead' })).slice(0, 1);
  const out = flows.map(f => {
    const copy = JSON.parse(JSON.stringify(f));
    const steps = copy.steps.map(s => {
      const next = { ...s, assignee: owner(s.assignee) };
      delete next.assignees; delete next.auto; delete next.hooks; delete next.review; delete next.skills;
      next.approval = { ...(s.approval || noApproval), eligibleIds: [] };
      if (next.decision) {
        const { ai, suggest, rules, ...rest } = next.decision;
        next.decision = { ...rest, who: people(rest.who).length ? people(rest.who) : [{ kind: 'lead' }] };
      }
      if (next.actions) next.actions = next.actions.map(a => ({ ...a, confirm: [{ kind: 'lead' }] }));
      if (next.conditions) {
        const keepJudge = j => ({ ...j, judge: { mode: j.judge?.mode === 'self' ? 'self' : 'ai' } });
        const fix = c => c.type === 'judge' ? keepJudge(c) : c.type === 'approve' ? { ...c, who: [{ kind: 'lead' }], mode: 'any' } : c;
        const back = next.conditions.back && { ...next.conditions.back, escalate: undefined };
        if (back?.escalate === undefined) delete back?.escalate;
        next.conditions = { ...next.conditions, before: next.conditions.before || [], pass: (next.conditions.pass || []).filter(c => !['gate', 'review'].includes(c.type)).map(fix), ...(back ? { back } : {}) };
        delete next.conditions.trouble;
      }
      return next;
    });
    const { after, editors, ...rest } = copy;
    void after; void editors;
    return { ...rest, id: newId(), isDefault: false, steps };
  });
  return { flows: out, notes };
}
