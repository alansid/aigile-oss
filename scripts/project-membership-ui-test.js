import assert from 'node:assert/strict';
import { findBrowser, startKit, until } from './browser-kit.js';

if (!findBrowser()) { console.log('project-membership-ui-test：略過（找不到瀏覽器）'); process.exit(0); }
const kit = await startKit('project-membership');
try {
  const join = async name => (await kit.call(null, '/api/join', 'POST', { name })).body;
  const admin = await join('名冊主管'), member = await join('工作成員'), visitor = await join('未加入者');
  const api = async (path, method = 'GET', payload) => {
    const r = await kit.call(admin.token, path, method, payload);
    assert.ok(r.status < 300, method + ' ' + path + ' ' + r.status);
    return r.body;
  };
  const proj = await api('/api/projects', 'POST', { name: '可見度驗收', slug: 'membership-check', visibility: 'open' });
  const control = await api('/api/projects', 'POST', { name: '對照公開專案', visibility: 'open' });
  assert.ok(control.id);
  const ai = await api('/api/my-ais', 'POST', { name: '名冊測試助手', roleKey: 'PG', role: '程式開發', projects: [proj.id],
    duties: '驗收', style: '驗收', autonomy: '驗收', mustConfirm: '驗收', handoff: '驗收' });
  const base = '/api/projects/' + encodeURIComponent(proj.id);
  const { js, goto, login } = await kit.browser();
  const query = s => 'document.querySelector(' + JSON.stringify(s) + ')';
  const wait = (expr, label) => until(() => js(expr), 15000, label);
  async function click(s) {
    await wait(query(s) + ' && !' + query(s) + '.disabled', s);
    await js(query(s) + '.click(); true');
  }
  const change = (s, value) => js('(()=>{const el=' + query(s) + '; el.value=' + JSON.stringify(value) + '; el.dispatchEvent(new Event("change",{bubbles:true})); return true})()');
  const url = '/p/membership-check/settings/basics', memberId = member.participant.participantId;
  await login(visitor.token, '/hub'); await click('[data-join-open]');
  await wait(query('#jl') + '?.textContent.includes("對照公開專案")', '公開專案清單已載入');
  assert.ok(await js(query('#jl') + '.textContent.includes("可見度驗收")'));
  await login(admin.token, url); await click('[data-project-access]');
  await wait(query('[data-visibility]') + '?.value === "open"', '可修改公開專案設定');
  await change('[data-visibility]', 'private');
  await until(async () => (await api('/api/projects')).items.find(p => p.id === proj.id)?.visibility === 'private', 15000, '儲存私有可見度');
  const add = '[data-add-members]', row = '[data-member-id="' + memberId + '"]';
  await wait(query(add + ' option[value="' + memberId + '"]') + ' && !' + query(add + ' button') + '.disabled', '選擇工作區成員');
  await js(query(add + ' option[value="' + memberId + '"]') + '.selected=true; ' + query(add) + '.requestSubmit(); true');
  await wait(query(row + ' [data-member-role]') + '?.value === "member"', '新增成員');
  await change(row + ' [data-member-role]', 'viewer'); await click('.confirm-root [data-ok]');
  await until(async () => (await api(base + '/members')).members.some(m => m.participantId === memberId && m.role === 'viewer'), 15000, '調整為唯讀成員');
  await goto(url); await click('[data-open="members"]'); await click('[data-open-roster]');
  const aiId = (await kit.call(ai.token, '/api/me')).body.participantId;
  const aiRow = '[data-person="' + aiId + '"]';
  await wait(query(aiRow) + '?.textContent.includes("名冊主管")', 'AI 所屬人類');
  assert.ok(await js(query(aiRow + ' [data-person-status]') + '.textContent.includes("已啟用")'));
  assert.ok(await js('!!' + query('[data-person="' + memberId + '"] [data-rank=workspaceRole]')));
  await login(member.token, url); await click('[data-project-access]');
  await wait(query('[data-visibility]') + '?.disabled', '唯讀可見度');
  assert.equal(await js('!!document.querySelector("[data-add-members],[data-remove-member],[data-member-role]")'), false);
  await goto('/p/membership-check/work');
  await wait('!!document.querySelector("#work-body") && !!document.querySelector("[data-tb-card-new]")', '唯讀成員看板已載入');
  assert.equal(await js('[...document.querySelectorAll("#card-new,[data-tb-card-new]")].some(el=>el.getClientRects().length > 0)'), false);
  await login(visitor.token, '/hub'); await click('[data-join-open]');
  await wait(query('#jl') + '?.textContent.includes("對照公開專案")', '重讀公開專案清單');
  assert.equal(await js(query('#jl') + '.textContent.includes("可見度驗收")'), false);
  console.log('project-membership-ui-test：名冊身分與狀態、變更成員角色、唯讀介面和非成員可見度通過');
} finally {
  await kit.stop();
}
