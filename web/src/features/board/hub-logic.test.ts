import assert from 'node:assert/strict';
import test from 'node:test';
import type { TodoItem } from '../../shared/todo/types.ts';
import { greeting, needGroups, orderProjects } from './hub-logic.ts';

test('問候照時段', () => {
  assert.deepEqual([4, 5, 11, 18].map(greeting), ['晚安', '早安', '午安', '晚安']);
});

test('同一專案的驗收合成一列，照類別固定順序', () => {
  const item = (kind: TodoItem['kind'], p: string, key: string): TodoItem => ({ kind, p, key, title: key });
  const groups = needGroups(
    [item('驗收', 'a', 'v1'), item('回覆', 'a', 'n1'), item('驗收', 'a', 'v2'), item('決策', 'b', 'c1')],
    'type',
    p => p ?? '',
  );
  assert.deepEqual(
    groups.map(g => [g.label, g.rows.length, g.count]),
    [
      ['要你決定', 1, 1],
      ['要你回覆', 1, 1],
      ['等你驗收', 1, 2],
    ],
  );
});

test('加星號排最前，沒去過也沒星號的放其他', () => {
  const r = orderProjects([
    { id: '1', name: 'b' },
    { id: '2', name: 'a', visitedAt: '2026-01-01' },
    { id: '3', name: 'c', starred: true },
  ]);
  assert.deepEqual(
    [r.ordered.map(p => p.id), r.recent.map(p => p.id), r.rest.map(p => p.id)],
    [['3', '2', '1'], ['3', '2'], ['1']],
  );
});
