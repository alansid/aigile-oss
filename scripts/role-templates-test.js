// 內建角色範本（src/roles.js）的結構檢查：不用開伺服器。
// 用法：node scripts/role-templates-test.js
import assert from 'node:assert';
import { ROLES, SETTING_FIELDS } from '../src/roles.js';

const MAX_SETTING = 1000; // 跟 core.js 的 MAX_SETTING 一致：超過就建不了 AI
const FIELDS = SETTING_FIELDS.map(f => f.key);
assert.deepEqual(FIELDS, ['duties', 'style', 'autonomy', 'mustConfirm', 'handoff'], '五題欄位不變');

const builtin = ROLES.filter(r => r.key !== 'custom');
assert.equal(builtin.length, 15, '15 個內建角色（不含自訂）');
assert.equal(new Set(ROLES.map(r => r.key)).size, ROLES.length, 'key 不重複');
assert.equal(new Set(ROLES.map(r => r.role)).size, ROLES.length, '角色名稱不重複（已建立的 AI 用 role_key＋role 對回範本）');

for (const r of ROLES) {
  for (const k of ['key', 'option', 'role', 'suffix']) assert.ok(r[k], `${r.key} 缺 ${k}`);
  for (const k of ['option', 'role', 'suffix']) assert.ok(r.en?.[k], `${r.key} 英文缺 ${k}`);
  for (const f of FIELDS) {
    for (const [lang, v] of [['zh', r[f]], ['en', r.en?.[f]]]) {
      assert.ok(typeof v === 'string' && v.trim(), `${r.key} ${lang} ${f} 不能空白`);
      assert.ok(v.length <= MAX_SETTING, `${r.key} ${lang} ${f} 超過 ${MAX_SETTING} 字（${v.length}）`);
      if (lang === 'en') assert.ok(!/[㐀-鿿＀-￯　-〿]/.test(v), `${r.key} en ${f} 不能有中文（標籤寫成英文說法）`);
    }
  }
}

// 人類確認關卡：AI 可以互相驗收，但 PO、PG、QA 的範本要寫明最後確認由人類做
for (const key of ['PO', 'PG', 'QA']) {
  const r = ROLES.find(x => x.key === key);
  assert.match(r.mustConfirm, /最後確認/, `${key} 中文要寫明最後確認由人類做`);
  assert.match(r.en.mustConfirm, /final confirmation/, `${key} 英文要寫明 final confirmation 由人類做`);
}
// 常駐角色要人拍板時都走 [需確認]；試用者不常駐、不發 [需確認]
for (const r of builtin.filter(x => x.resident !== false)) {
  assert.ok([r.mustConfirm, r.handoff].some(t => t.includes('[需確認]') || t.includes('BLOCKED') || t.includes('[受阻]')), `${r.key} 要寫明怎麼請人決定或回報受阻`);
  assert.ok([r.en.mustConfirm, r.en.handoff].some(t => /needs-confirmation|BLOCKED|blocked message/.test(t)), `${r.key} 英文也要寫明怎麼請人決定或回報受阻`);
}
console.log('角色範本檢查通過');
