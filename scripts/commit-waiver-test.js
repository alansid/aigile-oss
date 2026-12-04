import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { startKit } from './browser-kit.js';

const SHA = 'a'.repeat(40);
const OTHER_SHA = 'b'.repeat(40);
const ORIGIN = 'https://github.com/example/demo';
const kit = await startKit('p655');
let bridge;
try {
  const { call } = kit;
  const ok = result => {
    assert.ok(result.status < 300, `${result.status} ${JSON.stringify(result.body)}`);
    return result.body;
  };
  const owner = ok(await call(null, '/api/join', 'POST', { name: '規則管理員', role: 'PO' }));
  const [project] = ok(await call(owner.token, '/api/projects')).items;
  const url = '/api/projects/' + encodeURIComponent(project.id);
  const ai = ok(await call(owner.token, '/api/my-ais', 'POST', {
    name: '開發', projects: [project.id], roleKey: 'PG', role: 'PG', duties: 'd', style: 's', autonomy: 'a', mustConfirm: 'm', handoff: 'h',
  }));
  const token = await kit.aiToken(ai.participantId);
  const step = (id, action, dependsOn, pass = []) => ({
    id, name: id, action, dependsOn, skipWhen: 'never', scope: 'card', completion: 'manual', when: 'always', version: 2,
    assignee: { kind: 'person', id: ai.participantId },
    approval: { required: action !== 'develop', count: 1, allowAuthor: false, eligibleIds: [] },
    conditions: { before: [], pass },
  });
  const check = { id: 'deliver', type: 'check', items: [{ key: 'sha', label: '版本' }, { key: 'diff', label: '程式比較' }], onMissing: 'block' };
  const versionCheck = { ...check, items: [{ key: 'sha', label: '版本' }] };
  const releaseSteps = [['push', 'pushMain', '推主分支'], ['db', 'migrate', '正式庫遷移'], ['deploy', 'deploy', '部署']];
  const explicit = { id: 'owner', type: 'approve', who: [{ kind: 'person', id: owner.participant.participantId }], mode: 'any' };
  async function configureFlow(pass) {
    const { revision } = ok(await call(owner.token, url + '/workflow'));
    return ok(await call(owner.token, url + '/workflow', 'PUT', {
      mode: 'configured', baseRevision: revision, repositories: [], flows: [{
        id: 'main', name: '交付', cardTypes: [], isDefault: true, emergency: false,
        steps: [
          step('dev', 'develop', []), step('commit', 'commit', ['dev'], pass),
          step('push', 'pushMain', ['commit'], [versionCheck]), step('db', 'migrate', ['push'], [versionCheck]),
          step('deploy', 'deploy', ['db'], [versionCheck]),
        ],
      }],
    }));
  }
  async function configureRules(changes) {
    const { revision, rules, custom } = ok(await call(owner.token, url + '/approval-rules'));
    return ok(await call(owner.token, url + '/approval-rules', 'PUT', {
      revision, rules: rules.map(rule => ({ ...rule, method: changes[rule.id] || rule.method })), custom, confirmProjectName: project.name,
    }));
  }
  ok(await call(owner.token, url + '/repo', 'PUT', { items: [{ url: ORIGIN, branch: 'main', name: 'Demo', primary: true }] }));
  ok(await call(owner.token, url + '/review-settings', 'PUT', { cards: 'off', diffUpload: true }));
  await configureFlow([check]);
  ok(await call(owner.token, url + '/flow-v2', 'PUT', { on: true }));

  const cardOf = async id => ok(await call(token, '/api/cards/' + id));
  const flowStep = async (id, stepId) => (await cardOf(id)).workflow.steps.find(s => s.stepId === stepId);
  const mark = (id, stepId, options = {}) => call(token, `/api/cards/${id}/steps`, 'POST', { stepId, status: 'done', ...options });
  const protect = async (id, stepId) => (await flowStep(id, stepId)).conditions.find(c => c.type === 'protect');
  const reportVersion = (id, stepId) => call(token, `/api/cards/${id}/steps/${stepId}/report`, 'POST', {
    conditionId: 'deliver', items: [{ key: 'sha', value: SHA }],
  });
  let count = 0;
  async function createCard() {
    const { cardId } = ok(await call(token, '/api/cards', 'POST', {
      project: project.id, title: '提交卡 ' + (++count), requestId: 'p655-' + count, ownerId: ai.participantId, status: '進行中',
    }));
    ok(await mark(cardId, 'dev'));
    return cardId;
  }
  async function upload(id, version) {
    return ok(await call(token, `/api/cards/${id}/change-upload`, 'POST', {
      version, origins: [ORIGIN], files: [{ origin: ORIGIN, name: 'a.js', status: 'M', added: 1, removed: 0, lines: ['+x'] }],
      repositories: [{ origin: ORIGIN, fingerprint: 'c'.repeat(64), base: null, sha: version }],
    }));
  }

  const existingCard = await createCard();
  assert.equal((await protect(existingCard, 'commit')).state, 'waiting');
  assert.match((await cardOf(existingCard)).workflow.flowText, /請同意 commit/);
  await configureRules({ commit: 'notify' });
  assert.equal(await protect(existingCard, 'commit'), undefined);
  assert.doesNotMatch((await cardOf(existingCard)).workflow.flowText, /請同意 commit/);
  assert.equal((await mark(existingCard, 'commit')).body.error.code, 'CONDITIONS_PENDING');
  ok(await reportVersion(existingCard, 'commit'));
  await upload(existingCard, OTHER_SHA);
  assert.equal((await mark(existingCard, 'commit')).body.error.code, 'CONDITIONS_PENDING');
  await upload(existingCard, SHA);
  assert.equal((await mark(existingCard, 'commit', { sha: OTHER_SHA })).body.error.code, 'CONDITIONS_PENDING');
  const attempts = await Promise.all([mark(existingCard, 'commit'), mark(existingCard, 'commit')]);
  assert.ok(attempts.some(result => result.status === 200), JSON.stringify(attempts));
  assert.ok(attempts.every(result => result.status === 200 || result.body.error?.code === 'APPROVAL_RULES_CHANGED'), JSON.stringify(attempts));
  assert.equal((await flowStep(existingCard, 'commit')).status, 'done');
  for (const id of ['push', 'db', 'deploy']) assert.equal((await protect(existingCard, id)).state, 'waiting');
  const audit = async () => (await cardOf(existingCard)).log.filter(entry => entry.text.startsWith('commit 依專案設定不用問'));
  assert.equal((await audit()).length, 1);
  assert.match((await audit())[0].text, /規則管理員 於 \d{4}-\d{2}-\d{2}T.*第 1 版/);
  ok(await mark(existingCard, 'commit', { sha: SHA }));
  assert.equal((await audit()).length, 1);

  // Fresh MCP connection and a real comparison for an isolated test repository.
  const workspace = path.join(kit.dir, 'mcp');
  const repo = path.join(workspace, 'repo');
  const agent = 'PG_' + kit.get('SELECT code FROM participants WHERE id = ?', ai.participantId).code;
  const agentDir = path.join(workspace, '.aigile', agent);
  const watcherDir = path.join(workspace, '.aigile', 'watcher');
  for (const dir of [repo, agentDir, watcherDir]) fs.mkdirSync(dir, { recursive: true });
  const config = path.join(workspace, 'gitconfig');
  fs.writeFileSync(config, '');
  const env = { ...process.env, GIT_CONFIG_GLOBAL: config, GIT_CONFIG_NOSYSTEM: '1',
    AIGILE_MCP_NO_MAIN: '', AIGILE_WAKE_AGENT: agent, AIGILE_DIR: workspace };
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', ...args], {
    cwd: repo, env, encoding: 'utf8',
  }).trim();
  git('init', '-q', '-b', 'main');
  git('remote', 'add', 'origin', ORIGIN);
  fs.writeFileSync(path.join(repo, 'readme.md'), 'fixture\n');
  git('add', 'readme.md');
  git('commit', '-qm', 'Fixture base');
  const base = git('rev-parse', 'HEAD');
  fs.writeFileSync(path.join(agentDir, '.token'), token);
  fs.writeFileSync(path.join(agentDir, 'watcher.env'), `AIGILE_BASE=${kit.BASE}\nAIGILE_ME=${ai.participantId}\n`);
  const bridgeFile = path.join(watcherDir, 'aigile-mcp.mjs');
  fs.copyFileSync(new URL('../public/aigile-mcp.mjs', import.meta.url), bridgeFile);
  bridge = spawn(process.execPath, [bridgeFile, '--agent', agent], { cwd: workspace, env, stdio: ['pipe', 'pipe', 'inherit'], timeout: 40000 });
  const responses = createInterface({ input: bridge.stdout })[Symbol.asyncIterator]();
  let rpcId = 0;
  async function rpc(method, params) {
    const id = ++rpcId;
    bridge.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    for (;;) {
      const { value, done } = await responses.next();
      if (done) throw new Error('MCP test bridge closed');
      const message = JSON.parse(value);
      if (message.id === id) return message;
    }
  }
  async function tool(name, args) {
    const reply = await rpc('tools/call', { name, arguments: args });
    assert.ok(reply.result && !reply.result.isError, JSON.stringify(reply));
    return JSON.parse(reply.result.content[0].text);
  }
  await rpc('initialize', { protocolVersion: '2025-06-18' });
  assert.equal((await tool('aigile_me', {})).participantId, ai.participantId);
  const mcpCard = await createCard();
  const beforeApprovalRequests = kit.get("SELECT count(*) AS n FROM messages WHERE text LIKE '[需確認]%'").n;
  const nextCommit = (await tool('aigile_card_get', { cardId: mcpCard })).workflow.next.find(s => s.stepId === 'commit');
  assert.equal(nextCommit.needsApproval, false);
  assert.doesNotMatch(nextCommit.v2Note, /請同意 commit/);
  fs.appendFileSync(path.join(repo, 'readme.md'), 'update from fresh connection\n');
  git('add', 'readme.md');
  git('commit', '-qm', 'Fixture change');
  const actualSha = git('rev-parse', 'HEAD');
  const comparison = await tool('aigile_change_upload', { cardId: mcpCard, repos: [{ worktree: repo, base, sha: actualSha }] });
  assert.equal(comparison.version, actualSha);
  await tool('aigile_step_report', { cardId: mcpCard, stepId: 'commit', conditionId: 'deliver', items: [{ key: 'sha', value: actualSha }] });
  await tool('aigile_step_done', { cardId: mcpCard, stepId: 'commit', sha: actualSha });
  assert.equal((await flowStep(mcpCard, 'commit')).status, 'done');
  assert.equal(kit.get("SELECT count(*) AS n FROM messages WHERE text LIKE '[需確認]%'").n, beforeApprovalRequests);

  const strictRelease = await createCard();
  ok(await reportVersion(strictRelease, 'commit'));
  await upload(strictRelease, SHA);
  ok(await mark(strictRelease, 'commit'));
  await configureRules(Object.fromEntries(releaseSteps.map(([, operation]) => [operation, 'notify'])));
  for (const [id, operation, name] of releaseSteps) {
    assert.equal(await protect(existingCard, id), undefined);
    assert.equal((await mark(existingCard, id)).body.error.code, 'CONDITIONS_PENDING');
    ok(await reportVersion(existingCard, id));
    assert.equal((await mark(existingCard, id, { sha: OTHER_SHA })).body.error.code, 'CONDITIONS_PENDING');
    ok(await mark(existingCard, id, { sha: SHA }));
    assert.equal((await flowStep(existingCard, id)).status, 'done');
    assert.ok((await cardOf(existingCard)).log.some(entry => entry.text.startsWith(name + ' 依專案設定不用問')));
    await configureRules({ [operation]: 'card' });
    assert.equal((await flowStep(existingCard, id)).status, 'done');
    ok(await reportVersion(strictRelease, id));
    assert.equal((await protect(strictRelease, id)).state, 'waiting');
    assert.equal((await mark(strictRelease, id, { sha: SHA })).body.error.code, 'APPROVAL_REQUIRED');
    const approvalAction = { pushMain: 'push', migrate: '正式庫遷移', deploy: '部署' }[operation];
    const { messageId } = ok(await call(token, '/api/messages', 'POST', {
      project: project.id, cardId: strictRelease, requestId: 'p655-ask-' + id, text: `[需確認] 測試 ${name}\n請同意 ${approvalAction}：${SHA}`,
    }));
    ok(await call(owner.token, '/api/messages', 'POST', {
      project: project.id, replyToMessageId: messageId, requestId: 'p655-reply-' + id, text: `[回覆] 同意 ${approvalAction}：${SHA}`,
    }));
    ok(await mark(strictRelease, id, { sha: SHA }));
  }

  const incompleteCard = await createCard();
  await configureFlow([check, explicit]);
  const explicitCard = await createCard();
  assert.equal(await protect(explicitCard, 'commit'), undefined);
  assert.equal((await flowStep(explicitCard, 'commit')).conditions.find(c => c.id === explicit.id).state, 'waiting');
  ok(await reportVersion(explicitCard, 'commit'));
  await upload(explicitCard, SHA);
  ok(await mark(explicitCard, 'commit'));
  assert.equal((await flowStep(explicitCard, 'commit')).status, 'review');
  ok(await call(owner.token, `/api/cards/${explicitCard}/steps/commit/decide`, 'POST', { conditionId: explicit.id, result: 'approve' }));
  assert.equal((await flowStep(explicitCard, 'commit')).status, 'done');
  await configureRules({ commit: 'card' });
  assert.equal((await flowStep(existingCard, 'commit')).status, 'done');
  assert.equal((await protect(incompleteCard, 'commit')).state, 'waiting');
  const strictCommit = await createCard();
  assert.equal((await protect(strictCommit, 'commit')).state, 'waiting');
  const strictNext = (await tool('aigile_card_get', { cardId: strictCommit })).workflow.next.find(s => s.stepId === 'commit');
  assert.equal(strictNext.needsApproval, true);
  assert.match(strictNext.v2Note, /請同意 commit/);
  ok(await reportVersion(strictCommit, 'commit'));
  await upload(strictCommit, SHA);
  assert.equal((await mark(strictCommit, 'commit')).body.error.code, 'APPROVAL_REQUIRED');
  const confirmed = await tool('aigile_post', { project: project.id, cardId: strictCommit, text: `[需確認] 測試提交\n請同意 commit：${SHA}` });
  assert.ok(confirmed.messageId);
  console.log('project protection rules: passed');
} finally {
  bridge?.kill();
  await kit.stop();
}
