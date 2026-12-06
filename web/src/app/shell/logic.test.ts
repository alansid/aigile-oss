import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseRoute, routePath } from './logic.ts';

const projects = [{ id: 'prj_1', name: '平台', slug: 'plat' }];

test('網址與所在位置互相轉換', () => {
  for (const path of ['/', '/my-ai', '/p/plat/my-ai', '/p/plat/work', '/cross/messages', '/releases'])
    assert.equal(routePath(parseRoute(path, projects, ['prj_1']), projects), path);
});

test('舊的專案 id、名稱網址照樣認得；不是我的專案回總覽', () => {
  assert.equal(parseRoute('/p/%E5%B9%B3%E5%8F%B0/team', projects, ['prj_1']).view, 'prj_1');
  assert.deepEqual(parseRoute('/p/plat/work', projects, []), { view: 'hub', page: 'hub' });
});
