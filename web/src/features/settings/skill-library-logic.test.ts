import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultSkillProject, rankTemplates, templateShort, templateUsed } from './skill-library-logic.ts';
import type { SkillItem, SkillTemplateItem } from './types.ts';

const template = (name: string, roles?: string[], description = ''): SkillTemplateItem => ({
  name,
  title: name,
  description,
  text: '',
  version: 1,
  roles,
});

test('預設專案：最近去過的，沒去過就第一個', () => {
  const projects = [{ id: 'a' }, { id: 'b' }];
  const visited = [
    { id: 'a', visitedAt: '2026-01-01T00:00:00Z' },
    { id: 'b', visitedAt: '2026-02-01T00:00:00Z' },
    { id: 'gone', visitedAt: '2026-03-01T00:00:00Z' },
  ];
  assert.equal(defaultSkillProject(projects, visited), 'b');
  assert.equal(defaultSkillProject(projects, []), 'a');
  assert.equal(defaultSkillProject([], visited), '');
});

test('推薦順序：對得上角色的先放 2 個，接著通用的，其餘照原順序', () => {
  const list = [template('x', ['SA']), template('p1', ['PG']), template('p2', ['PG']), template('all', [])];
  const extra = template('p3', ['PG']);
  const project = {
    id: 'a',
    name: 'a',
    count: 0,
    ais: [{ participantId: '1', name: 'n', projectCount: 1, roleKey: 'PG' }],
  };
  assert.deepEqual(
    rankTemplates([...list, extra], project).map(x => x.name),
    ['p1', 'p2', 'all', 'p3', 'x'],
  );
});

test('套用過：只算上架中與待核准；列表只放第一句', () => {
  const item = (status: SkillItem['status']) =>
    ({ project: 'a', status, template: { name: 'x', version: 1 } }) as SkillItem;
  assert.ok(templateUsed([item('pending')], 'a', 'x'));
  assert.equal(templateUsed([item('removed')], 'a', 'x'), undefined);
  assert.equal(templateShort(template('x', [], '第一句。第二句。')), '第一句。');
  assert.equal(templateShort(template('x', [], 'First one. Second.')), 'First one.');
});
