// 系統與備份 › 下載備份（舊版 bkExport）：先拿清單，再一張表一頁一頁、文件一份一份拿，在瀏覽器組成一個 JSON
import { useState } from 'react';
import { api } from '../../../shared/api/api';
import { getToken } from '../../../shared/auth/session';
import { workspaceHeaders } from '../../../shared/auth/store';
import { L } from '../../../shared/i18n';
import { toast } from '../../../shared/ui/toast';

interface BackupPlan {
  format: string;
  formatVersion: number;
  appVersion: string;
  exportedAt: string;
  includeFiles: boolean;
  tables: { name: string; count: number }[];
  docs: string[];
}

function base64(bytes: Uint8Array) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

async function docBytes(id: string) {
  const res = await fetch(`/api/admin/backup/doc?id=${encodeURIComponent(id)}`, {
    headers: { ...workspaceHeaders(), Authorization: `Bearer ${getToken()}` },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

async function buildBackup(withFiles: boolean, progress: (done: number, total: number) => void) {
  const files = withFiles ? 1 : 0;
  const info = await api<BackupPlan>(`/api/admin/backup?files=${files}`);
  const tables: Record<string, unknown[]> = {};
  const docs: { id: string; b64: string }[] = [];
  const total = info.tables.reduce((n, x) => n + x.count, 0) + info.docs.length;
  let done = 0;
  for (const { name } of info.tables) {
    const rows: unknown[] = [];
    let after: number | null = 0;
    while (after !== null) {
      const page: { rows: unknown[]; next: number | null } = await api(
        `/api/admin/backup/rows?table=${name}&after=${after}&files=${files}`,
      );
      rows.push(...page.rows);
      done += page.rows.length;
      progress(Math.min(done, total), total);
      after = page.next ?? null;
    }
    tables[name] = rows;
  }
  for (const id of info.docs) {
    docs.push({ id, b64: base64(await docBytes(id)) });
    progress(++done, total);
  }
  const { format, formatVersion, appVersion, exportedAt, includeFiles } = info;
  return { format, formatVersion, appVersion, exportedAt, includeFiles, tables, docs };
}

function save(data: unknown) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
  a.download = `aigile-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

export function BackupExportCard() {
  const [withFiles, setWithFiles] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function run() {
    setBusy(true);
    setMessage(L('準備中…', 'Preparing…'));
    try {
      const out = await buildBackup(withFiles, (done, total) =>
        setMessage(L(`下載中… ${done} / ${total}`, `Downloading… ${done} / ${total}`)),
      );
      save(out);
      const n = (name: string) => out.tables[name]?.length ?? 0;
      const people = n('participants');
      const messages = n('messages');
      const cards = n('cards');
      const tail = withFiles
        ? L(`、${out.docs.length} 份文件`, `, ${out.docs.length} documents`)
        : L('（不含附件與文件）', ' (without attachments and documents)');
      setMessage(
        L(
          `備份完成：${people} 位成員、${messages} 則訊息、${cards} 張卡`,
          `Backup complete: ${people} members, ${messages} messages, ${cards} cards`,
        ) +
          tail +
          L('。', '.'),
      );
    } catch (err) {
      const text = L('備份失敗：', 'Backup failed: ') + (err as Error).message;
      setMessage(text);
      toast(text);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="pm-card">
      <div className="pm-card-head">
        <strong>{L('下載備份', 'Download backup')}</strong>
        <span className="muted small">
          {L(
            '整個工作區的資料（成員、專案、訊息、卡片、決策、技能、設定）存成一個檔。不含 Token、密碼與登入連結：匯入後其他人要你在「成員」按「重設登入」，AI 要主人重發 Token。',
            'Saves the whole workspace (members, projects, messages, cards, decisions, skills, settings) to one file. Tokens, passwords and sign-in links are left out: after importing, reset sign-in for others under Members, and AI owners reissue tokens.',
          )}
        </span>
      </div>
      <div className="pm-pad bk-row">
        <label className="bk-check">
          <input
            type="checkbox"
            id="bk-files"
            checked={withFiles}
            onChange={e => setWithFiles(e.target.checked)}
          />{' '}
          {L('含附件與專案文件', 'Include attachments and project documents')}
        </label>
        <button
          type="button"
          className="btn primary"
          data-bk="export"
          disabled={busy}
          onClick={() => void run()}
        >
          {L('下載備份', 'Download backup')}
        </button>
      </div>
      {message && (
        <p className="small bk-msg" id="bk-msg" role="status" aria-live="polite">
          {message}
        </p>
      )}
    </div>
  );
}
