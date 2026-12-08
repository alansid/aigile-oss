// 卡片「有沒有動資料庫」的自動判斷：提交改到遷移檔就勾上；子卡有動，母卡（含部署卡）照有動走。
// 伺服器不連 git，只看卡上附的比較與子卡設定。
const MIGRATION_FILE = /(^|\/)migrations\/.+\.sql$/;
const LOG = 'INSERT INTO card_log (card_seq, at, by_id, via, text) VALUES (?,?,?,?,?)';

// 第一張標了「有動資料庫」的子孫卡
export const DB_CHILD_SQL = `WITH RECURSIVE family(seq) AS (
  SELECT seq FROM cards WHERE parent_seq = ? AND project = ?
  UNION
  SELECT c.seq FROM cards c JOIN family f ON f.seq = c.parent_seq WHERE c.project = ?
)
SELECT c.* FROM family f JOIN cards c ON c.seq = f.seq
WHERE (SELECT s.touches_db FROM card_sizes s WHERE s.card_seq = f.seq ORDER BY s.seq DESC LIMIT 1) = 1
ORDER BY c.seq LIMIT 1`;

// 這張卡剛變成「有動資料庫」：往上每張母卡的紀錄寫依據；seqs 給呼叫的人重算流程
export async function dbAncestors(db, c, key, byId, at) {
  const rows = await db.all(`WITH RECURSIVE family(seq) AS (
    SELECT parent_seq FROM cards WHERE seq = ? AND project = ? AND parent_seq IS NOT NULL
    UNION
    SELECT c.parent_seq FROM cards c JOIN family f ON f.seq = c.seq WHERE c.parent_seq IS NOT NULL AND c.project = ?
  ) SELECT seq FROM family`, c.seq, c.project, c.project);
  const seqs = rows.map(r => r.seq);
  return { seqs, stmts: seqs.map(seq => [LOG, [seq, at, byId, '系統', `子卡 ${key} 有動資料庫，這張照「有動資料庫」走`]]) };
}

export async function markDbFromFiles(db, c, key, files, byId, at) {
  const file = files.find(f => MIGRATION_FILE.test(f.name));
  if (!file) return { seqs: [], stmts: [] };
  const cur = await db.get('SELECT size, touches_db FROM card_sizes WHERE card_seq = ? ORDER BY seq DESC LIMIT 1', c.seq);
  if (cur?.touches_db) return { seqs: [], stmts: [] };
  const reason = `提交改到遷移檔 ${file.name}`.slice(0, 300);
  const up = await dbAncestors(db, c, key, byId, at);
  return { seqs: up.seqs, stmts: [
    ['INSERT INTO card_sizes (card_seq, size, touches_db, reason, by_id, at) VALUES (?,?,?,?,?,?)', [c.seq, cur?.size || 'major', 1, reason, byId, at]],
    [LOG, [c.seq, at, byId, '系統', `自動勾「有動資料庫」：${reason}`]],
    ...up.stmts,
  ] };
}
