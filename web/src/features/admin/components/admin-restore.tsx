// 系統與備份 › 匯入備份（舊版 bkImport）：只有空站能匯入；先列數量確認，中斷後用同一個原檔續作
import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../../shared/api/api';
import { getToken } from '../../../shared/auth/session';
import { workspaceHeaders } from '../../../shared/auth/store';
import { L } from '../../../shared/i18n';
import { confirmDialog } from '../../../shared/ui/confirm';
import { toast } from '../../../shared/ui/toast';

interface Status {
  empty: boolean;
  restoring?: boolean;
  restoreId?: string | null;
  backupDigest?: string | null;
}
type Row = Record<string, unknown>;
interface Backup {
  format?: string;
  formatVersion?: number;
  appVersion?: string;
  exportedAt?: string;
  includeFiles?: boolean;
  tables: Record<string, Row[]>;
  docs?: { id: string; b64: string }[];
}
interface Finished {
  humans: number;
  ais: number;
  admin: { name: string };
}

const localTime = (iso?: string) => {
  const d = new Date(iso ?? '');
  if (Number.isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

async function digest(file: File) {
  if (!globalThis.crypto?.subtle) return undefined;
  const bytes = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return Array.from(new Uint8Array(bytes), x => x.toString(16).padStart(2, '0')).join('');
}

async function sendDoc(restoreId: string, id: string, b64: string) {
  const res = await fetch(
    `/api/admin/restore/doc?id=${encodeURIComponent(id)}&restoreId=${encodeURIComponent(restoreId)}`,
    {
      method: 'POST',
      headers: { ...workspaceHeaders(), Authorization: `Bearer ${getToken()}` },
      body: Uint8Array.from(atob(b64), c => c.charCodeAt(0)),
    },
  );
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new Error(data?.error?.message || `HTTP ${res.status}`);
  }
}

/** 一批最多 500 列、約 3 MB */
async function sendRows(restoreId: string, table: string, rows: Row[], sent: (n: number) => void) {
  for (let i = 0; i < rows.length;) {
    let j = i;
    let size = 0;
    while (j < rows.length && j - i < 500 && (size += JSON.stringify(rows[j]).length) < 3_000_000) j++;
    if (j === i) j = i + 1;
    await api('/api/admin/restore/rows', {
      method: 'POST',
      body: { restoreId, table, rows: rows.slice(i, j) },
    });
    sent(j - i);
    i = j;
  }
}

function Preview({ b }: { b: Backup }) {
  const count = (name: string) => b.tables[name]?.length ?? 0;
  const people = b.tables.participants ?? [];
  const humans = people.filter(p => p.kind === 'human');
  const ais = people.filter(p => p.kind === 'ai').length;
  const order = (p: Row) => `${String(p.created_at)}\n${String(p.id)}`;
  const admin = humans.filter(p => p.status === 'active').sort((x, y) => order(x).localeCompare(order(y)))[0];
  const adminName = String(admin?.name || L('你自己', 'yourself'));
  const without = b.includeFiles ? '' : L('（不含附件與文件）', ' (without attachments and documents)');
  const items = [
    L(
      `成員 ${people.length} 位（人類 ${humans.length}、AI ${ais}）`,
      `${people.length} members (${humans.length} people, ${ais} AIs)`,
    ),
    L(`專案 ${count('projects')} 個`, `${count('projects')} projects`),
    L(
      `訊息 ${count('messages')} 則、私訊 ${count('dms')} 則`,
      `${count('messages')} messages, ${count('dms')} direct messages`,
    ),
    L(`卡片 ${count('cards')} 張`, `${count('cards')} cards`),
    L(`技能 ${count('skills')} 版`, `${count('skills')} skill versions`),
    L(`專案文件 ${b.docs?.length ?? 0} 份`, `${b.docs?.length ?? 0} project documents`),
  ];
  return (
    <>
      <p>
        {L(
          `${b.appVersion || '?'} 版，${localTime(b.exportedAt)} 匯出${without}：`,
          `Version ${b.appVersion || '?'}, exported ${localTime(b.exportedAt)}${without}:`,
        )}
      </p>
      <ul className="bk-preview">
        {items.map(x => (
          <li key={x}>{x}</li>
        ))}
      </ul>
      <p>
        {L(
          '匯入後，你會變成備份裡的群組管理員（名字：',
          'After import you become the group admin in the backup (name: ',
        )}
        <b>{adminName}</b>
        {L(
          '），你現在的密碼與這台裝置照舊。其他人的登入與 AI 的 Token 都不在備份裡：請在「成員」按「重設登入」、請主人重發 Token。',
          '). Your password and this device stay. Sign-ins and AI tokens are not in the backup: reset sign-in under Members and ask owners to reissue tokens.',
        )}
      </p>
    </>
  );
}

export function RestoreCard() {
  const status = useQuery({
    queryKey: ['admin', 'backup-status'],
    queryFn: () => api<Status>('/api/admin/backup/status'),
  });
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function pick(file: File) {
    let b: Backup;
    try {
      b = JSON.parse(await file.text()) as Backup;
    } catch {
      return toast(L('讀不懂這個檔：不是 JSON', 'Can’t read this file: not JSON'));
    }
    if (b?.format !== 'aigile-backup' || !b.tables)
      return toast(L('這不是本平台的備份檔', 'This is not a backup from this platform'));
    let now: Status;
    let backupDigest: string | undefined;
    try {
      now = await api<Status>('/api/admin/backup/status');
      backupDigest = await digest(file);
    } catch (err) {
      return toast((err as Error).message);
    }
    if (now.restoring && now.backupDigest && (!now.restoreId || now.backupDigest !== backupDigest)) {
      return toast(
        L('請選擇開始這次還原時使用的原備份檔。', 'Select the original file used to start this restore.'),
      );
    }
    const resumeId = now.restoring && now.backupDigest ? now.restoreId : null;
    const ok = await confirmDialog({
      title: resumeId
        ? L('繼續未完成的還原？', 'Resume the interrupted restore?')
        : L('匯入這份備份？', 'Import this backup?'),
      confirmText: resumeId ? L('繼續還原', 'Resume restore') : L('匯入', 'Import'),
      message: <Preview b={b} />,
    });
    if (ok) await run(b, backupDigest, resumeId);
  }

  async function run(b: Backup, backupDigest: string | undefined, resumeId: string | null | undefined) {
    setBusy(true);
    setMessage(L('開始匯入…', 'Starting import…'));
    try {
      const { format, formatVersion, appVersion } = b;
      const restoreId =
        resumeId ||
        (
          await api<{ restoreId: string }>('/api/admin/restore/begin', {
            method: 'POST',
            body: { format, formatVersion, appVersion, backupDigest },
          })
        ).restoreId;
      const docs = b.docs ?? [];
      const total = Object.values(b.tables).reduce((n, rows) => n + rows.length, 0) + docs.length;
      let done = 0;
      const sent = (n: number) => {
        done += n;
        setMessage(L(`匯入中… ${done} / ${total}`, `Importing… ${done} / ${total}`));
      };
      for (const [table, rows] of Object.entries(b.tables)) await sendRows(restoreId, table, rows, sent);
      for (const d of docs) {
        await sendDoc(restoreId, d.id, d.b64);
        sent(1);
      }
      const fin = await api<Finished>('/api/admin/restore/finish', { method: 'POST', body: { restoreId } });
      setMessage(
        L(
          `匯入完成：${fin.humans} 位人類、${fin.ais} 隻 AI。即將重新整理…`,
          `Import complete: ${fin.humans} people, ${fin.ais} AIs. Reloading…`,
        ),
      );
      toast(L(`匯入完成，你現在是「${fin.admin.name}」`, `Import complete. You are now “${fin.admin.name}”`));
      setTimeout(() => location.reload(), 1500);
    } catch (err) {
      const text = L('匯入失敗：', 'Import failed: ') + (err as Error).message;
      setMessage(text + L('（請重新選擇原備份檔）', ' (Select the original backup file again.)'));
      toast(text);
      setBusy(false);
      void status.refetch();
    }
  }

  const st = status.data;
  return (
    <div className="pm-card">
      <div className="pm-card-head">
        <strong>{L('匯入備份', 'Import backup')}</strong>
        <span className="muted small">
          {L(
            '把備份搬到新架的站。會先列出數量讓你確認。',
            'Moves a backup to a new site. You see the counts before confirming.',
          )}
        </span>
      </div>
      <div className="pm-pad">
        {st?.restoring && (
          <p className="small" role="status" data-restore-lock="">
            {L('還原進行中，寫入已鎖定', 'Restore in progress. Writes are locked.')}
          </p>
        )}
        {!st && <p className="muted small">{status.error?.message ?? L('載入中…', 'Loading…')}</p>}
        {st && !st.empty && (
          <p className="small">
            {L(
              '這個站已經有資料，不能匯入；要搬家請在新架的空站匯入',
              'This site already has data, so it can’t import. To move, import on a fresh empty site.',
            )}
          </p>
        )}
        {st?.empty && (
          <>
            <p className="small">
              {!st.restoring
                ? L('這是空站，可以匯入備份。', 'This is an empty site; you can import a backup.')
                : st.backupDigest
                  ? L(
                      '選回原備份檔，繼續這次還原。',
                      'Select the original backup file to resume this restore.',
                    )
                  : L(
                      '這次還原沒有檔案指紋，選檔後會從頭匯入。',
                      'This restore has no file fingerprint. Selecting a backup will restart the import.',
                    )}
            </p>
            <button type="button" className="btn" disabled={busy} onClick={() => input.current?.click()}>
              {L('選擇備份檔…', 'Choose backup file…')}
            </button>
            <input
              ref={input}
              type="file"
              accept=".json,application/json"
              data-bk-file=""
              hidden
              onChange={e => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file && !busy) void pick(file);
              }}
            />
          </>
        )}
        <button
          type="button"
          className="link small"
          data-refresh-restore=""
          onClick={() => void status.refetch()}
        >
          {L('重新整理還原狀態', 'Refresh restore status')}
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
