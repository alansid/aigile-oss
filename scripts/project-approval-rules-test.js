import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { findBrowser, startKit, until } from './browser-kit.js';
import { syncProjectApprovalRules } from '../public/aigile-project-rules.mjs';

const kit = await startKit('project-approval-rules');
try {
  const join = async (name, role) => (await kit.call(null, '/api/join', 'POST', { name, role })).body;
  const owner = await join('規則管理員', 'PO');
  const viewer = await join('專案成員', 'UX');
  const outsider = await join('跨專案成員', 'PG');
  const projects = (await kit.call(owner.token, '/api/projects')).body.items;
  const [project, other] = projects;
  for (const [person, id] of [[viewer, project.id], [outsider, other.id]]) {
    const member = await kit.call(owner.token, `/api/participants/${person.participant.participantId}/projects`, 'PUT', { projects: [id] });
    assert.equal(member.status, 200);
  }
  const prefix = '/api/projects/' + encodeURIComponent(project.id);
  const endpoint = prefix + '/approval-rules';
  const fetchRules = token => kit.call(token, endpoint);
  const put = (token, data) => kit.call(token, endpoint, 'PUT', data);
  const untouched = (await fetchRules(owner.token)).body;
  assert.equal(untouched.revision, 0);
  assert.equal(untouched.rules.length, 8);
  assert.equal(untouched.rules.find(rule => rule.id === 'commit').method, 'existing');
  assert.equal((await kit.call(owner.token, prefix + '/flow-v2', 'PUT', { on: true })).status, 200);
  const before = (await fetchRules(owner.token)).body;
  assert.equal(before.rules.find(rule => rule.id === 'commit').method, 'card');
  assert.equal((await fetchRules(viewer.token)).body.editable, false);
  assert.equal((await fetchRules(outsider.token)).status, 404);

  const moved = { revision: before.revision, rules: before.rules.map(rule => rule.id === 'deploy' ? { ...rule, method: 'announce' } : rule), custom: [{ name: '更新內部手冊', method: 'group' }] };
  assert.equal((await put(viewer.token, moved)).status, 403);
  assert.equal((await put(owner.token, { ...moved, rules: moved.rules.slice(1) })).status, 400);
  assert.equal((await put(owner.token, { ...moved, custom: [{ name: 'ABC', method: 'group' }, { name: 'Ａｂｃ', method: 'agent' }] })).status, 400);
  const noConfirm = await put(owner.token, moved);
  assert.equal(noConfirm.body.error.code, 'CONFIRM_PROJECT_NAME');
  const approvedEdit = { ...moved, confirmProjectName: project.name };
  const results = await Promise.all([put(owner.token, approvedEdit), put(owner.token, approvedEdit)]);
  assert.deepEqual(results.map(result => result.status).sort(), [200, 409]);
  const saved = (await fetchRules(viewer.token)).body;
  assert.equal(saved.revision, 1);
  assert.equal(saved.rules.find(rule => rule.id === 'deploy').method, 'announce');
  assert.equal(saved.rules.find(rule => rule.id === 'commit').method, 'card');
  assert.equal(saved.history.length, 1);
  assert.equal(saved.history[0].loosened, true);
  assert.deepEqual(saved.custom, moved.custom);
  assert.equal((await kit.call(outsider.token, `/api/projects/${encodeURIComponent(other.id)}/approval-rules`)).body.revision, 0);

  if (findBrowser()) {
    const screen = '/p/' + encodeURIComponent(project.slug) + '/settings/approval-rules';
    const { login, js, cdp } = await kit.browser(1280, 900);
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
    await login(viewer.token, screen);
    await until(() => js("document.querySelectorAll('[data-rule-row]').length === 9"), 8000, 'member read-only settings');
    assert.ok(await js("Array.from(document.querySelectorAll('[data-rule-method]')).every(select => select.disabled)"));
    await login(owner.token, screen);
    await until(() => js("!!document.querySelector('[data-rule-add]')"), 8000, 'admin approval rules');
    assert.equal(await js("document.querySelectorAll('[data-rule-template]').length"), 4);
    await js("document.querySelector('[data-rule-add]').click(); const field = [...document.querySelectorAll('[data-rule-name]')].at(-1); field.value = '排內部定期檢查'; field.dispatchEvent(new Event('input', { bubbles: true }));");
    await until(() => js("!document.querySelector('#project-settings-save').hidden"));
    await js("document.querySelector('[data-settings-save]').click()");
    await until(async () => (await fetchRules(owner.token)).body.revision === 2, 8000, 'saving new action');
    await until(() => js("document.querySelector('#project-settings-save').hidden"));
    assert.match(await js("document.querySelector('[data-rule-preview]').textContent"), /排內部定期檢查/);
    assert.equal(await js('document.documentElement.scrollWidth'), 1280);
    if (process.env.APPROVAL_RULES_SHOT) {
      const { result } = await cdp('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.resolve(process.env.APPROVAL_RULES_SHOT), Buffer.from(result.data, 'base64'));
    }
  } else {
    console.log('project-approval-rules-test：畫面略過（找不到 Chrome／Edge）');
  }
  const ai = await kit.call(owner.token, '/api/my-ais', 'POST', {
    projects: [project.id], roleKey: 'PG', role: 'PG', name: '規則同步測試AI', duties: '測試', style: '清楚', autonomy: '本機測試', mustConfirm: '推主分支', handoff: '交給驗收',
  });
  assert.ok(ai.status < 300, JSON.stringify(ai.body));
  const aiToken = await kit.aiToken(ai.body.participantId);
  const count = async () => {
    const response = await fetch(kit.BASE + '/api/notifications/count?wake=1', {
      headers: { Authorization: `Bearer ${aiToken}`, 'X-Aigile-Approval-Rules': '1' },
    });
    assert.equal(response.status, 200);
    return response.json();
  };
  const initialCount = await count();
  const initialRules = (await fetchRules(owner.token)).body;
  assert.deepEqual(initialCount.approvalRuleVersions, { [project.id]: `${initialRules.revision}:1` });
  const changeDeploy = async (from, method) => {
    const response = await put(owner.token, {
      revision: from.revision, rules: from.rules.map(rule => rule.id === 'deploy' ? { ...rule, method } : rule),
      custom: from.custom, confirmProjectName: project.name,
    });
    assert.equal(response.status, 200, JSON.stringify(response.body));
    return response.body;
  };
  const loose = await changeDeploy(initialRules, 'notify');
  const afterLoose = await count();
  assert.equal(afterLoose.pending, initialCount.pending + 1);
  assert.equal(afterLoose.wake, initialCount.wake);
  const strict = await changeDeploy(loose, 'card');
  const afterStrict = await count();
  assert.equal(afterStrict.pending, afterLoose.pending + 1);
  assert.equal(afterStrict.wake, afterLoose.wake + 1);
  assert.deepEqual(afterStrict.approvalRuleVersions, { [project.id]: `${strict.revision}:1` });
  const reconnect = await fetch(kit.BASE + '/api/me/reconnect?tool=claude', {
    headers: { Authorization: `Bearer ${aiToken}`, 'X-Aigile-Approval-Rules': '1' },
  });
  assert.equal(reconnect.status, 200);
  assert.deepEqual(JSON.parse(decodeURIComponent(reconnect.headers.get('X-Aigile-Approval-Versions'))), afterStrict.approvalRuleVersions);
  assert.match(await reconnect.text(), /CLAUDE\.md/);

  for (const [tool, rulesFile] of [['claude', 'CLAUDE.md'], ['codex', 'AGENTS.md'], ['antigravity', '.agents/rules/aigile-project-approvals.md']]) {
    const root = path.join(kit.dir, tool), agentDir = path.join(root, '.aigile', 'PG_RULES');
    const file = path.join(root, rulesFile);
    fs.mkdirSync(agentDir, { recursive: true });
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '# 本地既有規則\n');
    const opts = { agentDir, tool, base: kit.BASE, token: aiToken, versions: afterStrict.approvalRuleVersions };
    assert.equal(await syncProjectApprovalRules(opts), true);
    const synced = fs.readFileSync(file, 'utf8');
    assert.match(synced, /^# 本地既有規則/);
    assert.match(synced, /本機提交：在卡片流程按同意/);
    assert.match(synced, /via: card/);
    assert.match(synced, /平台對提交、推主分支、部署和正式遷移的保護照常生效/);
    assert.equal(await syncProjectApprovalRules({ ...opts, base: 'http://127.0.0.1:1' }), false, 'same version is reused without a fetch');
    assert.equal(fs.readFileSync(file, 'utf8'), synced);
    assert.equal(await syncProjectApprovalRules({ ...opts, base: 'http://127.0.0.1:1', force: true }), true, 'setup refreshes even when the version agrees');
    assert.match(fs.readFileSync(file, 'utf8'), /目前無法確認專案的接入核准規則/);
    assert.equal(await syncProjectApprovalRules(opts), true, 'the same valid version can replace the fallback');
    assert.equal(await syncProjectApprovalRules({ ...opts, base: 'http://127.0.0.1:1', versions: { [project.id]: `${strict.revision + 1}:1` } }), true);
    const fallback = fs.readFileSync(file, 'utf8');
    assert.match(fallback, /目前無法確認專案的接入核准規則/);
    assert.doesNotMatch(fallback, /本機提交：在卡片流程按同意/);
  }
  console.log('Project approval rules: settings, version sync, wake-on-tightening, and safe fallback passed');
} finally {
  await kit.stop();
}
