// 開頁加速：app.js（約 370 KB）還在下載時，先用這台裝置存的登入把開頁一定要的請求發出去；app.js 的 api() 接手用，不會重發。
// 在 <head> 同步載入（很小、跟 style.css 同時下載），保證比 app.js 先跑。
// 訊息視窗、卡片第一頁的網址要跟 app.js 的 windowUrl()、firstCardsUrl() 一樣（boot-early-test 會檢查）。邀請、救援頁與網址帶登入碼時不先發
(function () {
  try {
    var t = localStorage.getItem('aigile-switch-token');
    if (!t || /^\/(invite|rescue)(\/|$)/.test(location.pathname) || /[?&]login=/.test(location.search)) return;
    var h = { Authorization: 'Bearer ' + t }, reqs = {};
    var workspace = sessionStorage.getItem('aigile-workspace') || '';
    if (workspace) h['X-Aigile-Workspace'] = workspace;
    if (document.hidden) h['X-Aigile-Bg'] = '1';
    var win = matchMedia('(max-width: 640px)').matches ? '/api/messages?limit=10' : '/api/messages?limit=300&span=12&min=20';
    var people = workspace && workspace !== 'default' ? '/api/roster' : '/api/participants';
    ['/api/me', '/api/projects', people, '/api/team-status', '/api/cards?status=open&limit=200&offset=0&counts=1', win].forEach(function (p) { reqs[p] = fetch(p, { headers: h }); reqs[p].catch(function () {}); });
    window.__aigileEarly = { token: t, workspaceId: workspace, reqs: reqs };
  } catch (e) {}
})();
