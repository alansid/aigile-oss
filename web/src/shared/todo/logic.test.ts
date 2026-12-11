import assert from 'node:assert/strict';
import test from 'node:test';
import type { Card } from '../cards/types.ts';
import { dmGroups, dueForMe, todoByView, todoItems, verifyingMe } from './logic.ts';
import type { Notice, TodoInput } from './types.ts';

const card = (patch: Partial<Card>): Card => ({
  cardId: 'AA-1',
  project: 'p1',
  title: '【平台】做事',
  type: '工作',
  status: '待確認',
  version: 1,
  updatedAt: '2026-01-01T00:00:00Z',
  ...patch,
});
const input = (patch: Partial<TodoInput>): TodoInput => ({
  meId: 'me',
  isHuman: true,
  mine: ['p1'],
  cards: [],
  cardsLoaded: true,
  suggestions: [],
  team: null,
  notices: [],
  joins: [],
  skillReviews: [],
  reviews: [],
  flow: { qa: [], late: [], delegated: [] },
  projectCodes: ['AA'],
  projects: [{ id: 'p1', name: '平台' }],
  answered: new Set(),
  texts: new Map(),
  dueForMe: () => true,
  ...patch,
});
const same = (s: string) => s;

test('等我驗收的卡算一件，標題去掉【】前綴', () => {
  const items = todoItems(input({ cards: [card({ waitFor: { participantId: 'me', name: '我' } })] }), same);
  assert.deepEqual(
    items.map(x => [x.kind, x.title, x.key]),
    [['驗收', 'AA-1 做事', 'v:AA-1']],
  );
  assert.equal(verifyingMe(card({ owner: { participantId: 'me', name: '我' } }), 'me', false), false);
});

test('掛在同一張驗收卡的獨立問題仍分開，流程轉知只算一次', () => {
  const notice = {
    notificationId: 'n1',
    messageId: 'm1',
    project: 'p1',
    preview: '請看 AA-1',
    createdAt: '2026-01-01T00:00:00Z',
    sender: { participantId: 'ai', name: 'AI' },
    reasons: ['mention'],
    ask: true,
  };
  const cards = [card({ waitFor: { participantId: 'me', name: '我' } })];
  assert.equal(todoItems(input({ cards, notices: [{ ...notice, cardIds: ['AA-1'] }] }), same).length, 2);
  assert.equal(
    todoItems(input({ cards, notices: [{ ...notice, cardIds: ['AA-1'], flowAction: 'do' }] }), same).length,
    1,
  );
  assert.equal(todoItems(input({ cards, notices: [notice] }), same).length, 2);
  assert.equal(todoItems(input({ notices: [notice] }), same).length, 1);
  assert.equal(todoItems(input({ notices: [notice], answered: new Set(['m1']) }), same).length, 0);
});

test('不是我專案的不算；件數照專案分，hub 含建案申請', () => {
  const items = todoItems(
    input({
      suggestions: [
        { suggestionId: 's1', kind: 'create', project: 'p1', create: { title: 'A' } },
        { suggestionId: 's2', kind: 'create', project: 'other', create: { title: 'B' } },
      ],
    }),
    same,
  );
  assert.deepEqual(todoByView(items, ['p1'], 2), { hub: 3, cross: 0, p1: 1 });
});

test('申請先給 leader，管理員超過一天才算', () => {
  const now = Date.parse('2026-01-03T00:00:00Z');
  assert.equal(dueForMe(['lead'], 'admin', true, '2026-01-02T12:00:00Z', now), false);
  assert.equal(dueForMe(['lead'], 'admin', true, '2026-01-01T00:00:00Z', now), true);
  assert.equal(dueForMe([], 'admin', true, '2026-01-02T12:00:00Z', now), true);
  assert.equal(dueForMe(['me'], 'me', false, '2026-01-02T12:00:00Z', now), true);
});

test('流程等我核准時列入待辦，並可對到步驟', () => {
  const items = todoItems(
    input({
      cards: [
        card({
          status: '進行中',
          flow: {
            kind: 'approve',
            act: 'protect',
            stepId: 's-deploy',
            stepName: '部署',
            waits: [{ participantId: 'me', name: '我' }],
            doers: [{ participantId: 'rel', name: 'REL' }],
          },
        }),
      ],
    }),
    same,
  );
  assert.deepEqual(
    items.map(x => [x.kind, x.title, x.key]),
    [['核准', 'AA-1 做事 · 部署', 'f:fa:AA-1:s-deploy']],
  );
});

test('dmGroups：同一毫秒連發的私訊，預覽用伺服器排在最前面（最新）那則', () => {
  const dm = (id: string, preview: string, createdAt: string): Notice => ({
    notificationId: id,
    messageId: 'm' + id,
    project: '預設專案',
    preview,
    createdAt,
    sender: { participantId: 'ai1', name: '程式助手' },
    reasons: ['dm'],
    dm: true,
  });
  // GET /api/notifications?order=desc：created_at DESC, rowid DESC
  const [g] = dmGroups(
    [
      dm('3', 'Latest inbox update', '2026-12-10T02:17:26.231Z'),
      dm('2', 'Another update', '2026-12-10T02:17:26.231Z'),
      dm('1', 'Return to inbox', '2026-12-10T02:17:26.230Z'),
    ],
    s => s,
  );
  assert.equal(g!.list.length, 3);
  assert.equal(g!.last.preview, 'Latest inbox update');
  // 順序亂掉時，時間較新的仍然勝出
  const [h] = dmGroups(
    [dm('1', 'old', '2026-12-10T02:17:26.230Z'), dm('2', 'new', '2026-12-10T02:17:26.231Z')],
    s => s,
  );
  assert.equal(h!.last.preview, 'new');
});
