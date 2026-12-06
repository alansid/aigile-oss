import assert from 'node:assert/strict';
import { findBrowser, startKit, until } from './browser-kit.js';

if (!findBrowser()) {
  console.log('project-management-ui-test：略過（找不到瀏覽器）');
  process.exit(0);
}

const kit = await startKit('project-management-ui');
try {
  const owner = (await kit.call(null, '/api/join', 'POST', { name: '看板管理員' })).body;
  const api = async (path, method = 'GET', payload) => {
    const result = await kit.call(owner.token, path, method, payload);
    assert.ok(result.status < 300, method + ' ' + path + ' ' + result.status);
    return result.body;
  };
  const project = await api('/api/projects', 'POST', { name: '看板驗收', slug: 'board-check' });
  const statuses = '/api/projects/' + encodeURIComponent(project.id) + '/statuses';
  const { login, goto, js } = await kit.browser();
  const query = selector => 'document.querySelector(' + JSON.stringify(selector) + ')';
  const wait = (expression, label) => until(() => js(expression), 12000, label);
  async function click(selector) {
    const el = query(selector);
    await wait(el + ' && !' + el + '.disabled', selector);
    await js(el + '.click(); true');
  }

  await login(owner.token, '/p/board-check/settings/basics');
  await click('[data-project-columns]');
  await click('[data-new-column]');
  const form = query('[data-column-editor] form');
  await js(form + '.elements.columnName.value="覆核中"; ' + form + '.elements.category.value="進行中"; ' +
    form + '.elements.color.value="blue"; ' + form + '.requestSubmit(); true');
  const added = await until(async () => (await api(statuses)).items.find(s => s.name === '覆核中'), 10000, '欄位新增');
  const row = '[data-sid="' + added.id + '"]';
  await click(row + ' [data-edit-column]');
  await js(form + '.elements.columnName.value="覆核完成前"; ' + form + '.requestSubmit(); true');
  await wait(query(row + ' b') + '?.textContent === "覆核完成前"', '更新欄名');
  await click(row + ' [data-move-up]');
  await click('[data-save-order]');
  await until(async () => (await api(statuses)).items.at(-1).id !== added.id, 10000, '後端儲存排序');
  await goto('/p/board-check/settings/basics');
  await click('[data-project-columns]');
  await wait(query(row + ' b') + '?.textContent === "覆核完成前"', '重新載入仍顯示新名稱');
  assert.notEqual(await js('document.querySelector("[data-column-row]:last-child").dataset.sid'), String(added.id));
  const card = await api('/api/cards', 'POST', { project: project.id, title: '覆核事項', requestId: 'board-audit-test', status: '進行中' });
  await goto('/p/board-check/work');
  await click('#tb-page [data-view=B]');
  const targetColumn = '.bcol[data-status-id="' + added.id + '"]';
  await wait('!!' + query(targetColumn) + ' && !!' + query('.bcol [data-card="' + card.cardId + '"]'), '看板載入自訂欄和待移動的卡');
  await js('const drag=new DataTransfer(); drag.setData("text/plain",' + JSON.stringify(card.cardId) + '); ' +
    query(targetColumn) + '.dispatchEvent(new DragEvent("drop",{dataTransfer:drag,bubbles:true})); true');
  await wait('!!' + query(targetColumn + ' [data-card="' + card.cardId + '"]'), '拖放後卡片出現在目的欄');
  assert.equal(String((await api('/api/cards/' + card.cardId)).statusId), String(added.id));
  await goto('/p/board-check/settings/basics'); await click('[data-project-columns]');
  await click(row + ' [data-delete-column]');
  const moveTo = await wait(form + '?.elements.moveTo?.value', '必須選擇同類別的接替欄位');
  await js(form + '.requestSubmit(); true');
  await wait('!' + query(row), '刪除自訂欄');
  const moved = await api('/api/cards/' + card.cardId);
  assert.equal(String(moved.statusId), moveTo);
  assert.equal(moved.status, '進行中');

  await goto('/hub'); await click('[data-hub-newproj]');
  await wait('!!' + query('[data-template-name]'), '專案範本編輯');
  await js(query('[data-template-name]') + '.value="內部流程"; ' + query('[data-template-visibility]') + '.value="private"; true');
  await click('[data-template-add]');
  await js('const lastColumn=document.querySelector("[data-template-rows] [data-column-row]:last-child"); ' +
    'lastColumn.querySelector("[name=columnName]").value="交付確認"; lastColumn.querySelector("[name=category]").value="進行中"; true');
  await click('[data-template-action=create]');
  const template = await until(async () => (await api('/api/workspace/project-templates')).items.find(p => p.name === '內部流程'), 12000, '另存新範本');
  await click('#modal-root [data-close]'); await click('[data-hub-newproj]');
  await wait(query('[data-template]') + '?.options.length > 1', '載入已儲存範本');
  await js(query('[data-template]') + '.value=' + JSON.stringify(template.id) + '; ' +
    query('[data-template]') + '.dispatchEvent(new Event("change",{bubbles:true})); true');
  await wait(query('[data-template-visibility]') + '?.value === "private"', '套用範本');
  await js('const newProject=document.querySelector("#np-form"); newProject.elements.name.value="從範本建立"; ' +
    'newProject.elements.name.dispatchEvent(new Event("input",{bubbles:true})); newProject.elements.url.value="example.test/repo"; newProject.requestSubmit(); true');
  await wait('document.querySelector("#np-form .error")?.textContent.includes("https://")', '程式庫連結格式提示');
  await js('newProject.elements.url.value="https://example.test/repo"; newProject.elements.branch.value="trunk"; ' +
    'const slug=document.querySelector("#np-slug"); slug.value="board-check"; slug.dispatchEvent(new Event("input")); newProject.requestSubmit(); true');
  await wait(query('#np-slug') + '.getAttribute("aria-invalid")==="true"', '網址代號衝突');
  await js('slug.value="template-check"; slug.dispatchEvent(new Event("input")); newProject.requestSubmit(); true');
  const cloned = await until(async () => (await api('/api/projects')).items.find(p => p.slug === 'template-check' && p.repo?.branch === 'trunk'), 15000, '建案並儲存程式庫');
  assert.equal(cloned.visibility, 'private');
  assert.equal(cloned.repo.url, 'https://example.test/repo');
  const clonedStatuses = await api('/api/projects/' + encodeURIComponent(cloned.id) + '/statuses');
  assert.ok(clonedStatuses.items.some(s => s.name === '交付確認' && s.category === '進行中'));

  // 留足兩頁資料，從瀏覽器驗證篩選、順序及分頁游標。
  const targets = Array.from({ length: 52 }, (_, i) => 'approval-' + String(i).padStart(2, '0'));
  const actor = owner.participant.participantId;
  const records = targets.map(target => [actor, target, '2026-01-15T12:00:00.000Z']);
  records.push(['other-actor', 'other-event', '2026-01-15T12:00:00.000Z'],
    [actor, 'earlier-event', '2025-12-01T12:00:00.000Z'], [actor, 'later-event', '2026-02-15T12:00:00.000Z']);
  const values = records.map(() => "(?, ?, 'status.update', ?, ?, ?)").join(',');
  kit.sql('INSERT INTO audit_log (workspace_id, project, action, actor_id, target_id, at) VALUES ' + values,
    ...records.flatMap(record => ['default', project.id, ...record]));
  await goto('/admin/audit');
  await click('[data-management-audit]');
  const auditForm = query('#modal-root form');
  const auditRows = 'Array.from(document.querySelectorAll("[data-audit-list] .settings-detail span"), el => el.textContent.trim().split(" ").at(-1))';
  await js(auditForm + '.elements.project.value=' + JSON.stringify(project.id) + '; ' +
    auditForm + '.elements.actorId.value=' + JSON.stringify(actor) + '; ' +
    auditForm + '.elements.startDate.value="2026-01-10"; ' + auditForm + '.elements.endDate.value="2026-01-20"; ' +
    auditForm + '.elements.action.value="status.update"; ' + auditForm + '.requestSubmit(); true');
  await wait(auditRows + '[0] === "approval-51" && ' + auditRows + '.length === 50', '篩選後第一頁');
  await click('[data-audit-more]:not([hidden])');
  await wait(auditRows + '.length === 52', '載入第二頁');
  assert.deepEqual(await js(auditRows), targets.slice().reverse());
  assert.equal(await js('!!document.querySelector("[data-audit-list] button, [data-audit-list] input")'), false);
  assert.ok(await js(query('[data-audit-more]') + '.hidden'));
  await js(auditForm + '.elements.action.value="no-such-action"; ' + auditForm + '.requestSubmit(); true');
  await wait(query('[data-audit-list]') + '.textContent.includes("沒有符合的紀錄")', '換條件後清空上一頁');
  assert.deepEqual(await js(auditRows), []);
  console.log('project-management-ui-test：欄位編輯、排序、刪欄移卡、稽核篩選與分頁通過');
} finally {
  await kit.stop();
}
