// 舊腳本 project-access-ui-test.js 的固定回應，整段在瀏覽器裡執行
export function installFixture(myId) {
  const realFetch = window.fetch.bind(window),
    project = '/api/projects/預設專案';
  const json = body =>
    new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });
  const statuses = ['待處理', '進行中', '已完成'].map((name, i) => ({
    id: 'col' + i,
    name,
    category: name,
    position: i,
    color: 'blue',
  }));
  statuses.push({ id: 'testing', name: '測試中', category: '進行中', position: 3, color: 'red' });
  const template = { id: 'starter', name: '範本甲', visibility: 'private', statuses: statuses.slice(0, 3) };
  const person = {
    participantId: myId,
    name: '測試管理員',
    memberType: 'human',
    role: 'admin',
    title: 'PO',
    memberships: [],
    workspaceRole: 'admin',
    platformRole: 'admin',
  };
  const calls = (window.fixtureCalls = []);
  window.fetch = async (url, init = {}) => {
    const path = decodeURIComponent(new URL(url, location.origin).pathname),
      method = init.method || 'GET';
    const body = init.body ? JSON.parse(init.body) : undefined;
    if (path === '/api/health') {
      const r = await realFetch(url, init);
      return json({ ...(await r.json()), directorySignIn: true });
    }
    if (path === '/api/me') {
      const r = await realFetch(url, init);
      return json({ ...(await r.json()), loginProvider: 'directory' });
    }
    if (path === '/api/auth/directory') {
      window.fixtureDirectoryAttempt = body.username;
      return new Response(JSON.stringify({ error: { code: 'FORBIDDEN', message: 'Invitation required' } }), {
        status: 403,
      });
    }
    if (path === '/api/projects' && method === 'GET')
      window.fixtureWorkspaceHeader = new Headers(init.headers).get('X-Aigile-Workspace');
    if (path === '/api/workspaces')
      return json({
        items: [
          { id: 'default', name: '預設', role: 'member' },
          { id: 'second', name: '工作區二', role: 'member' },
        ],
        currentWorkspaceId: sessionStorage.getItem('aigile-workspace') || 'default',
        canCreate: false,
      });
    if (path === '/api/workspace/settings')
      return json({ createProjects: 'approval', canManage: sessionStorage.fixtureRequestOnly !== 'true' });
    if (path === '/api/project-creation-requests' && method === 'GET')
      return json({ items: [], canReview: false });
    if (method !== 'GET') calls.push({ path, method, body: path === '/api/auth/reauth' ? undefined : body });
    if (path === '/api/platform/directory-identity') {
      const loginName = new URL(url, location.origin).searchParams.get('login');
      return json({ id: '12a34567-a1b2-4c3d-a321-ab1234567890', displayName: loginName });
    }
    if (path === '/api/participants/' + myId + '/directory-identity' && method === 'PUT')
      return json({ ok: true });
    if (path === '/api/project-creation-requests' && method === 'POST')
      return json({ id: 'request-1', status: 'pending' });
    if (path === '/api/workspace/delete-policy') {
      if (method === 'GET') return json({ recoveryDays: 30, deleteOwnMessages: 'admins' });
      if (!window.testVerified)
        return new Response(
          JSON.stringify({ error: { code: 'REAUTH_REQUIRED', message: 'Reauthentication required' } }),
          { status: 403 },
        );
      return json({ ok: true });
    }
    if (path === '/api/auth/reauth' && method === 'POST') {
      if (body.username !== 'fixture-user' || body.password !== 'fixture')
        return new Response('{}', { status: 400 });
      window.testVerified = true;
      return json({ ok: true });
    }
    if (path === '/api/audit-log')
      return json({
        items: [{ id: '1', action: 'project.restore', targetId: 'old', at: '2026-12-01T00:00:00Z' }],
        nextBefore: null,
      });
    if (
      path === '/api/projects/deleted' &&
      new URL(url, location.origin).searchParams.get('expired') === '1'
    ) {
      return json({
        items: window.noExpired
          ? []
          : [
              {
                projectId: 'expired',
                name: '保留的專案',
                purgeAt: '2026-11-30T00:00:00Z',
                canRestore: false,
              },
            ],
      });
    }
    if (path === '/api/projects/expired/purge-preview')
      return window.denyPreview
        ? new Response(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'Not found' } }), {
            status: 404,
          })
        : json({
            projectId: 'expired',
            name: '保留的專案',
            retentionMode: 'preview-only',
            counts: { cards: 7 },
            evidence: { approvals: 2 },
          });
    if (path === '/api/projects/deleted')
      return json({
        items: window.testRestored
          ? []
          : [{ projectId: 'old', name: '已封存專案', purgeAt: '2026-12-31T00:00:00Z', canRestore: true }],
      });
    if (path === '/api/message-clears') return json({ items: [] });
    if (path === '/api/projects/old/restore' && method === 'POST') {
      window.testRestored = true;
      return json({ ok: true });
    }
    if (path === '/api/projects' && method === 'GET') {
      const r = await realFetch(url, init),
        data = await r.json();
      for (const item of data.items || []) {
        item.visibility = sessionStorage.fixtureVisibility || 'review';
        item.canManage = sessionStorage.fixtureViewer !== 'true';
      }
      return json(data);
    }
    if (path === project + '/statuses')
      return json({
        items: statuses,
        categories: ['待處理', '進行中', '已完成'],
        colors: ['blue', 'red'],
        required: ['待處理', '進行中', '已完成'],
        limits: { name: 20, min: 3, max: 12 },
        canManage: true,
      });
    if (path === project + '/statuses/order') {
      statuses.sort((a, b) => body.ids.indexOf(a.id) - body.ids.indexOf(b.id));
      return json({ items: statuses });
    }
    if (path === project + '/members' && method === 'GET')
      return json({ members: [person], canManage: sessionStorage.fixtureViewer !== 'true' });
    if (path.endsWith('/board-status')) {
      const r = await realFetch(url.replace(/\/board-status$/, ''), { headers: init.headers });
      return json({ ...(await r.json()), statusId: body.statusId, statusName: '測試中' });
    }
    if (path === '/api/roster')
      return json({ members: [person], can: { assignPlatformAdmin: true, assignWorkspaceAdmin: true } });
    if (path === project + '/visibility') {
      sessionStorage.fixtureVisibility = body.visibility;
      return json({ visibility: body.visibility });
    }
    if (path === '/api/workspace/project-templates') return json({ items: [template], canManage: true });
    if (path.endsWith('/project-templates/starter')) return json(template);
    if (path === '/api/projects' && method === 'POST') return json({ id: 'copied' });
    return realFetch(url, init);
  };
}
