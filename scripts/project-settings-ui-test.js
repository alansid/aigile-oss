
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { join as joinPath } from 'node:path';
import { findBrowser, startKit, until } from './browser-kit.js';

if (!findBrowser()) {
  console.log('Skip project settings UI: Chrome or Edge required');
  process.exit(0);
}
const kit = await startKit('project-settings');
try {
  const join = async (name, role) => (await kit.call(null, '/api/join', 'POST', { name, role })).body;
  const owner = await join('SetAdmin', 'PO');
  const viewer = await join('SetViewer', 'UX');
  assert.ok(owner.token, JSON.stringify(owner.error || owner));
  assert.ok(viewer.token, JSON.stringify(viewer.error || viewer));
  const response = await kit.call(owner.token, '/api/projects');
  assert.equal(response.status, 200, JSON.stringify(response.body));
  const projects = response.body.items;
  const project = projects.find(p => !p.archived);
  const api = '/api/projects/' + encodeURIComponent(project.id);
  const root = '/p/' + encodeURIComponent(project.slug) + '/settings';
  const setMembers = await kit.call(owner.token, '/api/participants/' + viewer.participant.participantId + '/projects', 'PUT', { projects: [project.id] });
  assert.equal(setMembers.status, 200);
  const { login, js, cdp } = await kit.browser(1280, 900);
  const shot = async name => {
    const dir = process.env.PROJECT_SETTINGS_SHOTS;
    if (!dir) return;
    fs.mkdirSync(dir, { recursive: true });
    const { result } = await cdp('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(joinPath(dir, name + '.png'), Buffer.from(result.data, 'base64'));
  };
  const element = selector => js('!!document.querySelector(' + JSON.stringify(selector) + ')');
  const click = selector => js('document.querySelector(' + JSON.stringify(selector) + ').click();true');
  const go = section => click('[data-settings-section="' + section + '"]');
  const path = () => js('location.pathname');
  const save = '[data-settings-save]';
  await login(owner.token, root.replace('/settings', '/messages'));
  await until(() => element('[data-pset]'), 8000, 'project gear');
  await click('[data-pset]');
  await until(() => element('.settings-panel input[name=name]'), 8000, 'settings basics');
  assert.equal(await path(), root + '/basics');
  await shot('desktop-basics');
  assert.equal(await element('#pset-menu'), false);
  assert.equal(await js('document.querySelector("#project-settings-save").hidden'), true);
  await js('const x = document.querySelector(".settings-panel textarea");x.value="Project description";x.dispatchEvent(new Event("input",{bubbles:true}));true');
  await until(() => js('!document.querySelector("#project-settings-save").hidden'));
  await go('workflow');
  await until(() => element('.confirm-root'));
  // 放棄變更視窗要有內文（之前沒帶 message，內文顯示 undefined）
  assert.equal(await js('document.querySelector(".confirm-root .confirm-msg")?.textContent'), '你改的設定還沒儲存，離開後會不見。');
  assert.equal(await js('document.querySelector(".confirm-root").textContent.includes("undefined")'), false);
  await shot('desktop-discard');
  await click('.confirm-root [data-close]');
  assert.equal(await path(), root + '/basics');
  assert.equal(await js('document.querySelector(".settings-panel textarea").value'), 'Project description');
  await click(save);
  await until(async () => (await kit.call(owner.token, '/api/projects')).body.items.find(p => p.id === project.id).description === 'Project description');
  await until(() => js('document.querySelector("#project-settings-save").hidden'));
  await go('workflow');
  await until(() => element('[data-workflow-summary]'));
  assert.equal(await path(), root + '/workflow');
  await login(owner.token, root + '/workflow');
  await until(() => element('[data-workflow-summary]'), 8000, 'workflow deep link');
  assert.equal(await element('.workflow-form'), false);
  await click('[data-settings-edit-workflow]');
  await until(() => element('#modal-root .workflow-form'));
  assert.equal(await element('#modal-root .modal-foot [data-close] + [data-workflow-save].primary'), true);
  await click('[data-flow-template=simple]');
  await click('#modal-root .modal-foot [data-close]');
  await until(() => element('.confirm-root'));
  assert.equal(await js('document.querySelector(".confirm-root").textContent.includes("undefined")'), false, '流程編輯視窗的放棄確認也不會出現 undefined');
  await click('.confirm-root [data-close]');
  assert.equal(await element('#modal-root .workflow-form'), true);
  assert.equal(await js('document.querySelector("#project-settings-save").hidden'), true);
  await shot('desktop-workflow-editor');
  await click('#modal-root [data-workflow-save]');
  await until(() => js('!document.querySelector("#modal-root .workflow-form") && document.querySelectorAll(".settings-workflow-steps li").length === 5'));
  assert.equal(await path(), root + '/workflow');
  await shot('desktop-workflow');
  await go('repositories');
  await until(() => element('.settings-panel #repo-form'));
  await js('history.back();true');
  await until(async () => await path() === root + '/workflow' && await element('[data-workflow-summary]'));
  for (const [section, target] of Object.entries({
    membership: '.settings-members', roles: '[data-role-list]', knowledge: '.kb-ai-list',
    models: '#mc-proj', review: '.rv-set', templates: '#ctpl-mgr',
  })) {
    await go(section);
    await until(() => element('.settings-panel ' + target), 8000, section);
    assert.equal(await js('!document.querySelector("#modal-root").firstElementChild'), true);
  }
  const beforeTemplates = (await kit.call(owner.token, api + '/card-templates')).body.templates;
  const templateId = beforeTemplates[0].id;
  const templateOn = beforeTemplates[0].enabled !== false;
  await click('[data-ctpl-toggle="' + templateId + '"]');
  await until(() => js('!document.querySelector("#project-settings-save").hidden'));
  assert.equal((await kit.call(owner.token, api + '/card-templates')).body.templates[0].enabled !== false, templateOn);
  await click(save);
  await until(async () => ((await kit.call(owner.token, api + '/card-templates')).body.templates.find(t => t.id === templateId).enabled !== false) !== templateOn);
  await until(() => js('document.querySelector("#project-settings-save").hidden'));
  await go('membership');
  await until(() => element('[data-membership-ro]'));
  await click('[data-membership-ro="' + viewer.participant.participantId + '"]');
  await click(save);
  await until(async () => (await kit.call(owner.token, '/api/projects')).body.readOnly[project.id]?.includes(viewer.participant.participantId));
  await until(() => js('document.querySelector("#project-settings-save").hidden'));
  await click('[data-membership-ro="' + viewer.participant.participantId + '"]');
  await click(save);
  await until(async () => !(await kit.call(owner.token, '/api/projects')).body.readOnly[project.id]?.includes(viewer.participant.participantId));
  await cdp('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 1, mobile: true });
  await login(owner.token, root);
  await until(() => element('.settings-nav'));
  assert.equal(await js('getComputedStyle(document.querySelector(".settings-content")).display'), 'none');
  await shot('mobile-sections');
  await go('workflow');
  await until(() => element('[data-workflow-summary]'));
  assert.equal(await js('getComputedStyle(document.querySelector(".settings-nav")).display'), 'none');
  assert.equal(await element('.workflow-form'), false);
  assert.equal(await js('getComputedStyle(document.querySelector("[data-settings-edit-workflow]")).display'), 'none');
  assert.equal(await js('document.documentElement.scrollWidth <= innerWidth'), true);
  await shot('mobile-workflow');
  await click('.settings-mobile-back');
  assert.equal(await path(), root);
  await login(viewer.token, root);
  await until(() => element('.settings-nav [data-settings-section]'));
  assert.equal(await element('[data-settings-archive]'), false);
  for (const section of ['basics','repositories','membership','roles','workflow','review','templates','models','knowledge']) {
    await go(section);
    await until(() => js('!!document.querySelector(".settings-panel")?.textContent.trim()'), 8000, section + ' view only');
    assert.equal(await element('.settings-read-only'), true);
    assert.equal(await element('[data-settings-edit-workflow]'), false);
    assert.equal(await element('.settings-panel input:not([disabled]), .settings-panel textarea, .settings-panel [data-edit-row]'), false, section);
    await click('.settings-mobile-back');
  }
  assert.equal((await kit.call(viewer.token, api + '/workflow', 'PUT', {})).status, 403);
  const readOnly = await kit.call(owner.token, '/api/members/matrix', 'PUT', {
    changes: [{ id: viewer.participant.participantId, readOnlyIn: [project.id] }],
  });
  assert.equal(readOnly.status, 200);
  await login(viewer.token, root + '/roles');
  await until(() => element('.settings-read-only'));
  assert.equal(await element('[data-edit-row], [data-settings-archive]'), false);
  assert.equal(await js('getComputedStyle(document.querySelector(".settings-mobile-back")).textDecorationLine'), 'none');
  assert.equal(await js('getComputedStyle(document.querySelector(".settings-mobile-back")).color === getComputedStyle(document.querySelector("[data-settings-section][aria-current]")).color'), true);
  await shot('mobile-view-only');
  if (fs.existsSync('public/i18n/en.js')) {
    await js('localStorage.setItem("aigile-lang", "en");true');
    await login(owner.token, root);
    await until(() => js('document.querySelector(".project-settings-header h1")?.textContent === "Project settings"'), 8000, 'English settings');
    assert.match(await js('document.querySelector(".settings-nav").textContent'), /Repositories & branches.*Members & roles.*Workflow.*Knowledge base AI/);
    await shot('mobile-sections-en');
    await cdp('Emulation.clearDeviceMetricsOverride');
    await login(owner.token, root + '/workflow');
    await until(() => element('[data-workflow-summary]'));
    assert.equal(await js('document.querySelector(".settings-content h2").textContent'), 'Workflow');
    await until(() => js('!!document.querySelector("[data-settings-count=templates]").textContent'));
    assert.equal(await js('document.querySelector("[data-settings-count=templates]").textContent'), '1 template');
    await shot('desktop-workflow-en');
    await go('basics');
    await until(() => element('.settings-panel textarea'));
    await js('const x = document.querySelector(".settings-panel textarea");x.value="English draft";x.dispatchEvent(new Event("input",{bubbles:true}));true');
    await until(() => js('!document.querySelector("#project-settings-save").hidden'));
    await go('workflow');
    await until(() => element('.confirm-root'));
    assert.equal(await js('document.querySelector(".confirm-root .confirm-msg")?.textContent'), 'You have unsaved changes. They will be lost if you leave.');
    await shot('desktop-discard-en');
    await click('.confirm-root [data-close]');
  }
  console.log('PASS project settings: routing, drafts, mobile, permissions');
} finally {
  await kit.stop();
}
