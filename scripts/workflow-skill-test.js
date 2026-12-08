import assert from 'node:assert/strict';
import { findBrowser, startKit, until } from './browser-kit.js';

const kit = await startKit('workflow-skill');
try {
  const ok = r => { assert.ok(r.status < 300, JSON.stringify(r)); return r.body; };
  const error = (r, code) => { assert.ok(r.status >= 400, JSON.stringify(r)); assert.equal(r.body.error?.code, code); };
  const owner = ok(await kit.call(null, '/api/join', 'POST', { name: '測試管理員', role: 'PO' }));
  const project = ok(await kit.call(owner.token, '/api/projects')).items[0];
  const root = `/api/projects/${encodeURIComponent(project.id)}`;
  const workflow = root + '/workflow';
  const ai = ok(await kit.call(owner.token, '/api/my-ais', 'POST', { name: '測試程式助手', projects: [project.id], roleKey: 'PG', role: 'PG', duties: 'd', style: 's', autonomy: 'a', mustConfirm: 'm', handoff: 'h' }));
  const token = await kit.aiToken(ai.participantId);
  const upload = async (name, description, scripts = false) => ok(await kit.call(owner.token, root + '/skills', 'POST', { roles: ['UX'], files: [
    { path: 'SKILL.md', text: `---\nname: ${name}\ndescription: ${description}\n---\n\n${description}\n` },
    ...(scripts ? [{ path: 'scripts/check.js', text: 'console.log("fixture")\n' }] : []),
  ] }));
  await upload('review-checklist', '程式審查清單');
  await upload('screen-style', '介面規範一', true);
  await upload('screen-style', '介面規範二', true);
  ok(await kit.call(owner.token, root + '/flow-v2', 'PUT', { on: true }));
  const put = async text => {
    const { revision } = ok(await kit.call(owner.token, workflow));
    const lines = ['@PG 做', '要交 測試報告', ...(text ? [text] : [])].map((line, i) => ({ id: `line_${i}`, text: line }));
    const steps = [{ id: 'dev', name: '開發', action: 'custom', assignee: { kind: 'role', id: 'PG' }, dependsOn: [], version: 2,
      approval: { required: false, count: 1, allowAuthor: false, eligibleIds: [] }, text: { v: 1, lines } }];
    return kit.call(owner.token, workflow, 'PUT', { mode: 'configured', baseRevision: revision, repositories: [], flows: [{ id: 'main', name: '測試交付流程', cardTypes: [], isDefault: true, emergency: false, steps }] });
  };
    error(await put('用技能 missing'), 'FLOW_TEXT');
    error(await put('Use skill screen-style@9'), 'FLOW_TEXT');
    const valid = 'Use skill review-checklist, screen-style@1';
    const saved = ok(await put(valid));
    assert.deepEqual(saved.flows[0].steps[0].skills, [{ name: 'review-checklist', version: null }, { name: 'screen-style', version: 1 }]);

    if (findBrowser()) {
      const { login, js, cdp } = await kit.browser(1280, 900);
      const click = async selector => {
        const query = `[...document.querySelectorAll(${JSON.stringify(selector)})].find(element => element.getClientRects().length)`;
        await until(() => js(`!!${query}`), 8000, selector);
        await js(`${query}.click(); true`);
      };
      const open = async () => {
        await click('[data-settings-edit-workflow]');
        await click('[data-testid=wf-view-list]');
        await click('[data-step-id=dev]');
        await until(() => js("!!document.querySelector('[data-skill-ref=screen-style]')"), 8000, 'locked skill');
      };
      await login(owner.token, '/p/main/settings/workflow');
      await open();
      assert.match(await js("document.querySelector('[data-skill-ref=screen-style]').innerText"), /第 1 版[\s\S]*有新版/);
      await click('.fe-skills summary');
      await until(() => js("!!document.querySelector('.fe-skills details[open] input[type=search]')"), 5000, 'skill picker opened');
      await js(`(() => {
        const field = [...document.querySelectorAll('.fe-skills details[open] input[type=search]')].find(input => input.getClientRects().length);
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, 'screen-style');
        field.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
      })()`);
      await until(() => js("[...document.querySelectorAll('.fe-skills details[open]')].some(details => [...details.querySelectorAll('[data-skill-toggle]')].map(input => input.dataset.skillToggle).join() === 'screen-style')"), 5000, 'skill search');
      await click('[data-skill-toggle=screen-style]:enabled');
      await until(() => js("!document.querySelector('[data-skill-ref=screen-style]')"), 5000, 'skill removed');
      await click('[data-skill-toggle=screen-style]:enabled');
      await click('[data-skill-ref=screen-style] .ui-sel-btn');
      await click('.ui-sel-menu [role=option][data-value="1"]');
      assert.equal(await js('document.documentElement.scrollWidth <= innerWidth'), true, '1280 no overflow');
      if (process.env.WORKFLOW_SKILL_SHOT) {
        const { writeFile } = await import('node:fs/promises');
        await js("document.querySelector('.fe-skills').scrollIntoView({ block: 'center' }); true");
        const image = await cdp('Page.captureScreenshot', { format: 'png' });
        await writeFile(process.env.WORKFLOW_SKILL_SHOT, Buffer.from(image.result.data, 'base64'));
      }
      await click('[data-testid=workflow-editor-save]');
      await until(() => js("!document.querySelector('[data-testid=workflow-editor-modal]')"), 8000, 'saved workflow');
      await open();
      assert.match(await js("document.querySelector('[data-skill-ref=screen-style]').innerText"), /第 1 版[\s\S]*有新版/);
    }

    const card = ok(await kit.call(token, '/api/cards', 'POST', { project: project.id, title: '測試交件', requestId: 'workflow-skill-1', ownerId: ai.participantId, status: '進行中' }));
    const cardUrl = `/api/cards/${card.cardId}`;
    const full = async () => ok(await kit.call(token, cardUrl)).workflow;
    assert.match((await full()).flowText, /screen-style 第 1 版（尚未回報安裝）/);
    const manifest = ok(await kit.call(token, '/api/me/skills')).items;
    const screen = manifest.find(it => it.name === 'screen-style');
    assert.equal(screen?.version, 1);
    assert.equal(screen?.own, true);
    assert.equal(screen?.install, false);
    error(await kit.call(token, `/api/me/skills/${screen.skillId}/files`), 'NOT_ALLOWED');
    ok(await kit.call(owner.token, `/api/my-ais/${ai.participantId}/skills/${screen.skillId}`, 'PUT', { allow: true }));
    ok(await kit.call(token, `/api/me/skills/${screen.skillId}/files`));
    ok(await kit.call(token, '/api/me/skills/installed', 'POST', { skillIds: manifest.map(it => it.skillId) }));
    assert.match((await full()).flowText, /版本正確/);
    const report = input => kit.call(token, `${cardUrl}/steps/dev/report`, 'POST', { conditionId: 'line_1', items: [{ key: 'tests', value: '5/5' }], ...input });
    const done = (input, who = token, url = cardUrl) => kit.call(who, `${url}/steps`, 'POST', { stepId: 'dev', status: 'done', ...input });
    error(await report({}), 'SKILL_REQUIRED');
    const skills = [{ name: 'review-checklist', skipped: '測試略過原因' }, { name: 'screen-style', version: 2 }];
    const handed = ok(await report({ skills }));
    assert.equal(handed.steps[0].skillsUsed[1].mismatch, true);
    error(await done({}), 'SKILL_REQUIRED');
    const args = { cardId: card.cardId, stepId: 'dev', skills };
    const result = ok(await kit.call(token, '/api/mcp', 'POST', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'aigile_step_done', arguments: args } }));
    assert.equal(JSON.parse(result.result.content[0].text).status, 'done');
    assert.equal((await full()).steps[0].skillsUsed[0].skipped, '測試略過原因');
    assert.equal(kit.get("SELECT COUNT(*) AS n FROM card_step_events WHERE ev = 'skillsUsed'").n, 1, '重複回報不重覆留紀錄');
    ok(await kit.call(owner.token, root + '/skills/review-checklist/remove', 'POST'));
    error(await put(valid), 'FLOW_TEXT');
    assert.equal((await full()).steps[0].skills[0].available, false);

  console.log('Workflow skill test passed');
} finally { await kit.stop(); }
