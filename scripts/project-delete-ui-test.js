// 已封存專案移入復原區，確認頁列出影響範圍，再驗證後可在期限內還原為封存。
// 手機 375 不橫向捲動。本機暫存資料庫＋無頭 Chrome／Edge，不連正式站。用法：node scripts/project-delete-ui-test.js（找不到瀏覽器就略過）
import assert from 'node:assert';
import { startKit, findBrowser, until, sleep } from './browser-kit.js';

if (!findBrowser()) { console.log('project-delete-ui-test：略過（找不到 Chrome／Edge）'); process.exit(0); }
const kit = await startKit('projdel');
try {
  const liu = (await kit.call(null, '/api/join', 'POST', { name: '林志明', role: 'PO' })).body;
  const wang = (await kit.call(null, '/api/join', 'POST', { name: '陳小美', role: 'UX' })).body;
  const np = (await kit.call(liu.token, '/api/projects', 'POST', { name: '舊專案', code: 'OLD' })).body;
  const pid = np.items.find(p => p.name === '舊專案').id;
  await kit.call(liu.token, `/api/participants/${wang.participant.participantId}/projects`, 'PUT', { projects: ['預設專案', pid] });
  const ai = (await kit.call(liu.token, '/api/my-ais', 'POST', { projects: [pid], roleKey: 'PG', role: 'PG', name: '舊專案的AI', duties: 'x', style: 'x', autonomy: 'x', mustConfirm: 'x', handoff: 'x' })).body;
  for (let i = 0; i < 3; i++) await kit.call(liu.token, '/api/messages', 'POST', { project: pid, text: '舊專案訊息 ' + i, requestId: 'm' + i });
  assert.equal((await kit.call(liu.token, `/api/projects/${encodeURIComponent(pid)}/archive`, 'POST')).status, 200, '封存');
  const password = 'project-ui-password';
  assert.equal((await kit.call(liu.token, '/api/me/password', 'PUT', {username:'project-admin',newPassword:password,newPasswordAgain:password})).status, 200);
  const device = (await kit.call(null,'/api/auth/password','POST',{username:'project-admin',password})).body;

  const { js, login, cdp } = await kit.browser(1280, 900);
  await cdp('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 1, mobile: true });
  const openProjects = async () => {
    await login(device.token, '/admin/projects');
    await until(() => js("!!document.querySelector('.pm-ptable')"), 8000, '專案表格');
    await sleep(300);
  };
  const row = `.pm-prow[data-pj="${pid}"]`;
  await openProjects();
  assert.ok(await js(`!!document.querySelector('${row} [data-pp="purge"]')`), '已封存專案可移到復原區');
  assert.ok(!(await js("[...document.querySelectorAll('.pm-prow:not(.archived) [data-pp=\"purge\"]')].length")), '沒封存的沒有');
  assert.ok(!(await js('document.documentElement.scrollWidth > innerWidth + 1')), '375 沒有橫向捲動');
  // 確認框：數量、只屬於這個專案的 AI 會暫停、復原期限及名稱確認。
  await js(`document.querySelector('${row} [data-pp="purge"]').click(); true`);
  await until(() => js("!!document.querySelector('.confirm-root [data-expect]')"), 8000, '確認框');
  const msg = await js("document.querySelector('.confirm-root').textContent");
  for (const k of ['刪除已封存專案？','30 天內復原為封存狀態','訊息 3','卡片 0','將暫停的 AI','舊專案的AI','請輸入「舊專案」確認']) assert.ok(msg.includes(k), '確認框寫：' + k + '｜' + msg);
  assert.ok(await js("document.querySelector('.confirm-root [data-ok]').disabled"), '還沒輸入名稱不能按');
  assert.ok(await js("document.querySelector('.confirm-root [data-ok]').classList.contains('danger')"), '紅色按鈕');
  assert.ok(!(await js('document.documentElement.scrollWidth > innerWidth + 1')), '375 確認框沒有橫向捲動');
  await js("(() => { const i = document.querySelector('.confirm-root [data-expect]'); i.value = '舊專'; i.dispatchEvent(new Event('input')); return true; })()");
  assert.ok(await js("document.querySelector('.confirm-root [data-ok]').disabled"), '名稱不對不能按');
  await js("(() => { const i = document.querySelector('.confirm-root [data-expect]'); i.value = '舊專案'; i.dispatchEvent(new Event('input')); return true; })()");
  assert.ok(!(await js("document.querySelector('.confirm-root [data-ok]').disabled")), '名稱對了可以按');
  await js("document.querySelector('.confirm-root [data-ok]').click(); true");
  await until(() => js("!!document.querySelector('#device-reauth input[type=password]')"),8000,'裝置再驗證');
  await js(`const f=document.querySelector('#device-reauth'); f.querySelector('[type=password]').value=${JSON.stringify(password)}; f.requestSubmit(); true`);
  await until(() => js(`!document.querySelector('${row}')`), 8000, '表格拿掉');
  assert.equal((await kit.call(wang.token, '/api/me')).status, 200, '成員照常');
  const restoreButton = '#modal-root [data-restore-kind="0"]';
  await js("document.querySelector('[data-recovery-center]').click(); true");
  await until(() => js(`!!document.querySelector('${restoreButton}')`), 8000, '可復原的專案');
  assert.match(await js("document.querySelector('#modal-root').textContent"),/舊專案[\s\S]*可復原至/);
  assert.match(await js("document.querySelector('[data-recovery-deadline]').textContent"), /剩餘 (29|30) 天/);
  assert.ok(!(await js('document.documentElement.scrollWidth > innerWidth + 1')), '375 復原區沒有橫向捲動');
  await js("localStorage.setItem('aigile-lang', 'en'); true");
  await openProjects();
  await js("document.querySelector('[data-recovery-center]').click(); true");
  await until(() => js(`!!document.querySelector('${restoreButton}')`), 8000, '英文復原區');
  assert.match(await js("document.querySelector('#modal-root').textContent"),/Deleted projects[\s\S]*舊專案[\s\S]*Recoverable until/);
  await js(`document.querySelector('${restoreButton}').click(); true`);
  await until(() => js(`!!document.querySelector('${row} [data-pp="unarchive"]')`),8000,'專案復原為封存');
  assert.ok((await kit.call(liu.token, '/api/my-ais')).body.items.some(a => a.participantId === ai.participantId),'AI 恢復');
  await login(device.token, '/admin/audit');
  await until(() => js('!!document.querySelector("[data-recovery-policy]")'), 8000, '復原期限設定入口');
  await js('document.querySelector("[data-recovery-policy]").click(); true');
  await until(() => js('!!document.querySelector("#modal-root input[name=days]")'), 8000, '復原期限');
  await js('const policyForm=document.querySelector("#modal-root form"); policyForm.elements.days.value="35"; policyForm.requestSubmit(); true');
  await until(async () => (await kit.call(device.token, '/api/workspace/delete-policy')).body.recoveryDays === 35, 8000, '同裝置驗證有效期間再次儲存');
  assert.equal(await js('!!document.querySelector("#device-reauth")'), false);
  console.log('project-delete-ui-test：全部通過');
} catch (e) {
  console.error('project-delete-ui-test 失敗：', e.message);
  process.exitCode = 1;
} finally {
  await kit.stop();
}
