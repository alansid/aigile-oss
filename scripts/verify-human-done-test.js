// 遷移 010：人自己完成、還沒驗收的舊卡補成已驗收；AI 完成的、決策卡不動；增量同步拿得到；重跑不再改
// 驗收的畫面在 web/e2e/board-actions.spec.ts、inbox.spec.ts、work-overview.spec.ts。用法：node scripts/verify-human-done-test.js
import fs from 'node:fs';
import assert from 'node:assert';
import { DatabaseSync } from 'node:sqlite';

// ---------- D 遷移 010（不用瀏覽器） ----------
{
  const db = new DatabaseSync(':memory:');
  db.exec(fs.readFileSync(new URL('../src/schema.sql', import.meta.url), 'utf8'));
  const now = '2026-11-01T00:00:00.000Z';
  const person = db.prepare('INSERT INTO participants (id, kind, name, code, token, created_at, updated_at) VALUES (?,?,?,?,?,?,?)');
  person.run('p_h', 'human', '劉昱志', 'H001', 'tok_h', now, now);
  person.run('p_a', 'ai', '示範PG', 'A001', 'tok_a', now, now);
  const card = db.prepare("INSERT INTO cards (seq, uid, project, type, title, status, created_by, created_at, updated_at, done_by, done_at, verified_by, verified_at) VALUES (?, 'u' || ?, '預設專案', ?, ?, ?, 'p_h', ?, ?, ?, ?, ?, ?)");
  card.run(1, 1, '工作', '人完成的舊卡', '已完成', now, now, 'p_h', now, null, null);
  card.run(2, 2, '工作', 'AI 完成的卡', '已完成', now, now, 'p_a', now, null, null);
  card.run(3, 3, '決策', '人完成的決策卡', '已完成', now, now, 'p_h', now, null, null);
  card.run(4, 4, '工作', '人完成、已驗收', '已完成', now, now, 'p_h', now, 'p_a', '2026-11-02T00:00:00.000Z');
  card.run(5, 5, '工作', '人完成後又打開', '進行中', now, now, 'p_h', now, null, null);
  const migSql = fs.readFileSync(new URL('../migrations/010_verify_human_done.sql', import.meta.url), 'utf8');
  db.exec(migSql);
  const got = db.prepare('SELECT seq, verified_by, verified_at FROM cards ORDER BY seq').all().map(r => `${r.seq}:${r.verified_by}:${r.verified_at}`);
  assert.deepEqual(got, [`1:p_h:${now}`, '2:null:null', '3:null:null', '4:p_a:2026-11-02T00:00:00.000Z', '5:null:null'], 'D 遷移 010 只補人完成、還沒驗收的已完成卡（AI 完成、決策卡、已驗收、沒完成的不動）：' + got);
  // 增量同步：已開著的畫面、AI 用 updated_at > 游標 拿更新；補驗收的那張要拿得到，其他不動
  const since = db.prepare('SELECT seq, version FROM cards WHERE updated_at > ? ORDER BY seq').all(now).map(r => `${r.seq}:${r.version}`);
  assert.deepEqual(since, ['1:2'], 'D 補驗收的那張 updated_at、version 都更新，舊游標的增量同步拿得到；其他列不動：' + since);
  db.exec(migSql);
  assert.deepEqual(db.prepare('SELECT seq, version FROM cards WHERE updated_at > ? ORDER BY seq').all(now).map(r => `${r.seq}:${r.version}`), ['1:2'], 'D 重跑不會再改（version 還是 2）');
  db.close();
}

console.log('verify-human-done-test：全部通過');
