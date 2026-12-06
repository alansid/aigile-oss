// 成員頁「依專案」的搜尋篩選列與「開放申請加入」卡（舊版 findBarHtml、joinPanelHtml）
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../../../shared/api/api';
import { keys } from '../../../shared/api/keys';
import { store } from '../../../shared/auth/store';
import { L } from '../../../shared/i18n';
import { confirmDialog } from '../../../shared/ui/confirm';
import { Select } from '../../../shared/ui/select';
import { toast } from '../../../shared/ui/toast';
import { JoinReviewModal } from '../../settings';
import { SearchInput } from '../../../shared/ui/search-input';

export interface MemberFind {
  q: string;
  kind: string;
  role: string;
}

// 篩選條件記在這台裝置（鍵名照舊版）；搜尋字不記
const FIND_KEY = 'aigile-find:perm';

export function useMemberFind() {
  const [find, setFind] = useState<MemberFind>(() => {
    try {
      const saved = JSON.parse(store.get(FIND_KEY) || '{}') as Partial<MemberFind>;
      return { q: '', kind: saved.kind || '', role: saved.role || '' };
    } catch {
      return { q: '', kind: '', role: '' }; // 記壞了就當沒記
    }
  });
  const update = (patch: Partial<MemberFind>) => {
    const next = { ...find, ...patch };
    setFind(next);
    store.set(FIND_KEY, JSON.stringify({ kind: next.kind, role: next.role, proj: '' }));
  };
  return [find, update] as const;
}

export function MemberFindBar({
  find,
  roles,
  shown,
  total,
  onChange,
}: {
  find: MemberFind;
  roles: string[];
  shown: number;
  total: number;
  onChange: (patch: Partial<MemberFind>) => void;
}) {
  const [open, setOpen] = useState(false);
  const on = !!(find.kind || find.role);
  const hint = L('找名字、代號、角色', 'Find by name, code or role');
  return (
    <div className={open ? 'fb open' : 'fb'}>
      <SearchInput
        className="fb-q"
        placeholder={hint}
        aria-label={hint}
        autoComplete="off"
        value={find.q}
        id="fb-q-perm"
        onValue={q => onChange({ q })}
      />
      <button
        type="button"
        className={`btn small fb-more${on ? ' on' : ''}`}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {L('篩選', 'Filter')}
        {on ? ' ·' : ''} ▾
      </button>
      <div className="fb-f">
        <Select
          label={L('人或 AI', 'Person or AI')}
          value={find.kind}
          options={[
            { value: '', label: L('類型：全部', 'Type: all'), keep: true },
            { value: 'human', label: L('人', 'Human'), keep: true },
            { value: 'ai', label: 'AI', keep: true },
          ]}
          onChange={kind => onChange({ kind })}
        />
        <Select
          label={L('角色', 'Role')}
          value={find.role}
          options={[
            { value: '', label: L('角色：全部', 'Role: all'), keep: true },
            ...roles.map(r => ({ value: r, label: r, keep: true })),
          ]}
          onChange={role => onChange({ role })}
        />
      </div>
      <span className="fb-cnt" aria-live="polite">
        {shown === total
          ? L(`${total} 人`, `${total} people`)
          : L(`顯示 ${shown}／${total}`, `Showing ${shown}/${total}`)}
      </span>
      {shown !== total && (
        <button
          type="button"
          className="link small fb-clear"
          onClick={() => onChange({ q: '', kind: '', role: '' })}
        >
          {L('清除篩選', 'Clear filters')}
        </button>
      )}
    </div>
  );
}

export interface JoinSetting {
  open?: boolean;
  note?: string;
  pending?: number;
}

export function JoinPanel({
  project,
  projectName,
  join,
}: {
  project: string;
  projectName: string;
  join?: JoinSetting;
}) {
  const qc = useQueryClient();
  const open = join ? !!join.open : true; // 專案預設開放申請
  const [reviewing, setReviewing] = useState(false);

  async function save(next: boolean, note: string) {
    try {
      await api(`/api/projects/${encodeURIComponent(project)}/join-settings`, {
        method: 'PUT',
        body: { open: next, note },
      });
      await qc.invalidateQueries({ queryKey: keys.projects() });
      toast(next ? L('已開放申請加入', 'Join requests are on') : L('已關閉申請', 'Join requests are off'));
    } catch (err) {
      toast((err as Error).message);
    }
  }

  async function toggle() {
    if (!open) {
      const ok = await confirmDialog({
        title: L(`開放申請加入「${projectName}」？`, `Let people request to join "${projectName}"?`),
        confirmText: L('打開', 'Turn on'),
        message: L(
          '專案名稱和說明會給整個群組看到（包括不在這個專案的同仁）。送出的申請要專案負責人或管理員核准才會加入。',
          'The project name and note become visible to the whole workspace. Requests need a project lead or admin to approve.',
        ),
      });
      if (!ok) return;
    }
    await save(!open, join?.note ?? '');
  }

  const title = L('新成員可以申請加入這個專案', 'New members can request to join this project');
  return (
    <div className="pm-join">
      <div className="pm-set">
        <div className="pm-set-t">
          <b>{title}</b>
          <span className="pm-sub">
            {L(
              '打開時（預設），群組裡還不在這個專案的人會在主畫面與「申請加入專案」看到這個專案的名稱和說明，送出申請後要 leader 或你核准才會加入；關掉就只能由你直接加人',
              'On by default: people outside the project see its name and note and can request to join; a lead or you must approve. Off: only you can add people.',
            )}
          </span>
        </div>
        <button
          type="button"
          className="pm-sw"
          role="switch"
          aria-checked={open}
          aria-label={L('開放申請加入', 'Allow join requests')}
          data-pj-join={project}
          onClick={() => void toggle()}
        />
      </div>
      {open && (
        <label className="pm-join-note">
          <span className="muted small">
            {L(
              '給申請的人看的說明（選填，100 字內）',
              'Note for applicants (optional, up to 100 characters)',
            )}
          </span>
          <input
            key={`${project}:${join?.note ?? ''}`}
            data-pj-join-note={project}
            maxLength={100}
            defaultValue={join?.note ?? ''}
            onBlur={e => {
              const note = e.target.value.trim();
              if (note !== (join?.note ?? '')) void save(true, note);
            }}
          />
        </label>
      )}
      {!!join?.pending && (
        <button type="button" className="link small pm-join-go" onClick={() => setReviewing(true)}>
          <span className="pill-tag yellow">{L(`待審 ${join.pending}`, `${join.pending} pending`)}</span>{' '}
          {L('看申請 ›', 'View requests ›')}
        </button>
      )}
      {reviewing && <JoinReviewModal project={project} onClose={() => setReviewing(false)} />}
    </div>
  );
}
