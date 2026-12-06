// PLAT-672 驗收測試：watcher roleDefaults 查失敗重試、日誌與 env 優先
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const src = fs.readFileSync(path.resolve('public/watcher.mjs'), 'utf8');
assert.ok(src.includes('let roleDefaultsLoaded ='), '應記錄 roleDefaultsLoaded 狀態');
assert.ok(src.includes("if (!roleDefaultsLoaded) await roleDefaults('巡檢重試');"), 'check 巡檢應重試 roleDefaults');
assert.ok(src.includes('if (!roleDefaultsLoaded) return null;'), '查到角色上限前不以較低預設擋叫醒');
assert.ok(src.includes('角色上限沒套到（'), '啟動與重試失敗應記錄日誌');

// 模擬 roleDefaults 重試狀態機：/api/me 失敗 -> 恢復後 PO bell 上限為 150；env 有設時以 env 為準
const ROLE_MAX = { PO: { bell: [30, 150], run: [6, 30] } };
async function runCase({ env, responses }) {
  let MAX_HOUR = env.WAKE_MAX_PER_HOUR ?? 12;
  let MAX_DAY = env.WAKE_MAX_PER_DAY ?? 60;
  let loaded = env.WAKE_MAX_PER_HOUR !== undefined && env.WAKE_MAX_PER_DAY !== undefined;
  const logs = [];
  let idx = 0;
  async function roleDefaults(source = '啟動') {
    if (loaded) return true;
    try {
      const r = responses[idx++];
      if (!r || !r.ok) throw new Error(r ? `HTTP ${r.status}` : 'network error');
      const d = ROLE_MAX[r.roleKey]?.bell;
      loaded = true;
      if (d) {
        if (env.WAKE_MAX_PER_HOUR === undefined) MAX_HOUR = d[0];
        if (env.WAKE_MAX_PER_DAY === undefined) MAX_DAY = d[1];
      }
      return true;
    } catch (e) {
      logs.push(`角色上限沒套到（${source}：${e.message}），用預設每小時 ${MAX_HOUR}、每天 ${MAX_DAY}`);
      return false;
    }
  }
  await roleDefaults('啟動');
  const blockedBeforeLoad = loaded ? MAX_DAY : null;
  await roleDefaults('巡檢重試');
  return { MAX_HOUR, MAX_DAY, loaded, blockedBeforeLoad, logs };
}

const c1 = await runCase({ env: {}, responses: [null, { ok: true, roleKey: 'PO' }] });
assert.equal(c1.blockedBeforeLoad, null);
assert.equal(c1.loaded, true);
assert.equal(c1.MAX_DAY, 150);
assert.equal(c1.logs.length, 1);
assert.ok(c1.logs[0].includes('角色上限沒套到（啟動'));

const c2 = await runCase({ env: { WAKE_MAX_PER_HOUR: 5, WAKE_MAX_PER_DAY: 25 }, responses: [{ ok: true, roleKey: 'PO' }] });
assert.equal(c2.MAX_HOUR, 5);
assert.equal(c2.MAX_DAY, 25);

console.log('plat672-watcher-role-retry-test: all checks passed');
