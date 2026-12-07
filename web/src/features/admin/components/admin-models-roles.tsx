import { isAdminOf } from '../../../shared/permissions/members';
import { dueForMe } from '../../../shared/todo/logic';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../../shared/api/api';
import { keys } from '../../../shared/api/keys';
import { useProjects } from '../../../shared/api/queries';
import { useJoinRequests, useSkillsLibrary } from '../../settings';
import { L, t } from '../../../shared/i18n';
import { confirmDialog } from '../../../shared/ui/confirm';
import { toast } from '../../../shared/ui/toast';
import { fmtK } from '../../settings';
import type { AdminSectionKey } from '../logic';
import type { InviteItem } from '../types';

interface AdminModelsRes {
  moved: { name: string; project: string }[];
  projects: { project: string; name: string; connections: number; cloudAis: number; tokensToday: number }[];
  unassigned: { id: string; name: string; kindLabel: string; keyLast4?: string }[];
}

export function AdminModelsSection({
  onOpenProjectModels,
}: {
  onOpenProjectModels: (projectId: string) => void;
}) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['admin', 'model-connections'],
    queryFn: () => api<AdminModelsRes>('/api/admin/model-connections'),
  });

  if (q.isLoading) return <p className="muted pm-pad">{t('載入中…')}</p>;
  if (q.error) return <p className="error pm-pad">{(q.error as Error).message}</p>;
  const d = q.data!;

  async function seenMoved() {
    try {
      await api('/api/admin/model-connections/moved-seen', { method: 'POST', body: {} });
      await qc.invalidateQueries({ queryKey: ['admin', 'model-connections'] });
    } catch (err) {
      toast((err as Error).message);
    }
  }

  async function deleteUnassigned(id: string, name: string) {
    const ok = await confirmDialog({
      title: L(`刪除「${name}」？`, `Delete "${name}"?`),
      danger: true,
      confirmText: L('刪除整組設定', 'Delete configuration'),
      message: L(
        '這組舊的全站設定沒有 AI 在用。刪除後金鑰也一起刪掉，不能復原。',
        'No AIs use this legacy global connection. Deleting removes the key permanently.',
      ),
    });
    if (!ok) return;
    try {
      await api(`/api/admin/model-connections/${encodeURIComponent(id)}`, { method: 'DELETE' });
      await qc.invalidateQueries({ queryKey: ['admin', 'model-connections'] });
      toast(L('已刪除', 'Deleted'));
    } catch (err) {
      toast((err as Error).message);
    }
  }

  const label = (name: string) => (name.endsWith('專案') ? name : name + '專案'); // i18n-ok：組進外層句型
  const projectName = (id: string) => d.projects.find(p => p.project === id)?.name ?? id;
  const moved = d.moved
    .map(x => t(`原本的「${x.name}」已搬到有雲端 AI 在用的「${label(projectName(x.project))}」`))
    .join(L('；', '; '));
  const usage = (p: AdminModelsRes['projects'][number]) =>
    p.connections
      ? t(`${p.connections} 組設定 · ${p.cloudAis} 隻雲端 AI · 今天 ${fmtK(p.tokensToday)} token`)
      : t('還沒有設定');

  return (
    <div className="mc-page">
      {moved && (
        <div className="mc-bill mc-moved" role="status">
          <p>{t(`模型設定已改成各專案自己設定（11/26）。${moved}，金鑰不變，雲端 AI 不用重設。`)}</p>
          <button type="button" className="btn small" data-mcadm="seen" onClick={() => void seenMoved()}>
            {t('知道了')}
          </button>
        </div>
      )}
      <p className="muted small">
        {t('金鑰改在專案的「設定 › 模型設定」設定，費用算在各專案自己的金鑰上。')}
      </p>
      <div className="pm-card">
        <table className="pm-table mc-over mc-wide">
          <thead>
            <tr>
              <th scope="col">{t('專案')}</th>
              <th scope="col" className="num">
                {t('設定數')}
              </th>
              <th scope="col" className="num">
                {L('雲端 AI', 'Cloud AIs')}
              </th>
              <th scope="col" className="num">
                {t('今天 token')}
              </th>
            </tr>
          </thead>
          <tbody>
            {d.projects.map(p => (
              <tr key={p.project}>
                <td>
                  <button type="button" className="link" onClick={() => onOpenProjectModels(p.project)}>
                    {p.name}
                  </button>
                </td>
                <td className="num">{p.connections || '—'}</td>
                <td className="num">{p.cloudAis || '—'}</td>
                <td className="num">{p.connections ? fmtK(p.tokensToday) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <ul className="mc-over-list mc-narrow">
          {d.projects.map(p => (
            <li key={p.project}>
              <button type="button" className="link" onClick={() => onOpenProjectModels(p.project)}>
                {p.name}
              </button>
              <span className="muted small">{usage(p)}</span>
            </li>
          ))}
        </ul>
      </div>
      {d.unassigned.length > 0 && (
        <div className="pm-card">
          <div className="pm-card-head">
            <strong>{t(`還沒搬的舊全站設定 · ${d.unassigned.length}`)}</strong>
          </div>
          <p className="muted small pm-pad">
            {t(
              '這幾組沒有雲端 AI 在用，所以沒有搬。要用的話，請到那個專案的「設定 › 模型設定」重貼金鑰，再把這裡刪掉。',
            )}
          </p>
          {d.unassigned.map(c => (
            <div key={c.id} className="mc-top pm-pad">
              <b>{c.name}</b>
              <span className="muted small">
                {c.kindLabel}
                {c.keyLast4 ? ` · ${t(`金鑰 ••••${c.keyLast4}`)}` : ''}
              </span>
              <span className="grow" />
              <button
                type="button"
                className="btn small danger-outline"
                onClick={() => void deleteUnassigned(c.id, c.name)}
              >
                {t('刪除')}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function AdminRolesSection({
  isAdmin,
  leadProjectIds,
  onOpenProjectRoles,
  onDiscussRole,
}: {
  /** 「＋ 跟 AI 討論新角色」：打開跟自己 AI 的私訊 */
  onDiscussRole?: (projectId: string) => void;
  isAdmin: boolean;
  leadProjectIds: string[];
  onOpenProjectRoles: (projectId: string) => void;
}) {
  const qc = useQueryClient();
  const projQ = useProjects();
  const projects = projQ.data?.items ?? [];
  const pjs = projects.filter(p => !p.archived && (isAdmin || leadProjectIds.includes(p.id)));

  if (!pjs.length) {
    return (
      <p className="muted">
        {L('你不是任何專案的負責人，不能管理本專案角色。', 'You are not a project lead of any project.')}
      </p>
    );
  }

  async function toggleRole(pj: string, key: string, status?: string) {
    const off = status !== 'disabled';
    if (off) {
      const ok = await confirmDialog({
        title: L('停用角色？', 'Disable role?'),
        confirmText: L('停用', 'Disable'),
      });
      if (!ok) return;
    }
    try {
      await api(`/api/projects/${encodeURIComponent(pj)}/roles/${encodeURIComponent(key)}`, {
        method: 'PUT',
        body: { status: off ? 'disabled' : 'active' },
      });
      await qc.invalidateQueries({ queryKey: keys.projects() });
      toast(off ? L('已停用', 'Disabled') : L('已啟用', 'Enabled'));
    } catch (err) {
      toast((err as Error).message);
    }
  }

  async function deleteRole(pj: string, key: string) {
    const ok = await confirmDialog({
      title: L('刪除角色？', 'Delete role?'),
      confirmText: t('刪除'),
      danger: true,
    });
    if (!ok) return;
    try {
      await api(`/api/projects/${encodeURIComponent(pj)}/roles/${encodeURIComponent(key)}`, {
        method: 'DELETE',
      });
      await qc.invalidateQueries({ queryKey: keys.projects() });
      toast(L('已刪除', 'Deleted'));
    } catch (err) {
      toast((err as Error).message);
    }
  }

  return (
    <div className="stack">
      <p className="muted small pr-note">
        {L(
          '本專案角色只出現在該專案的角色選單。內建角色（PO、PG、UX…）所有專案共用，不在這裡改。',
          'Project roles only appear in that project. Built-in roles are shared across all projects.',
        )}
      </p>
      {pjs.map(pj => {
        const defs = pj.roles ?? [];
        return (
          <section key={pj.id} className="pr-proj">
            <div className="pr-head">
              <b>
                {projectDisplayName(pj.id, pj.name)} · {L('角色', 'Roles')}
              </b>
              {onDiscussRole && (
                <button
                  type="button"
                  className="btn small"
                  data-pr-new={pj.id}
                  onClick={() => onDiscussRole(pj.id)}
                >
                  {t('＋ 跟 AI 討論新角色')}
                </button>
              )}
              <button type="button" className="btn small" onClick={() => onOpenProjectRoles(pj.id)}>
                {L('前往專案設定 ›', 'Open project settings ›')}
              </button>
            </div>
            {defs.length ? (
              defs.map(d => {
                const off = d.status === 'disabled';
                return (
                  <div key={d.key} className={`pr-row${off ? ' off' : ''}`}>
                    <span className="pr-key" aria-hidden="true">
                      {d.key}
                    </span>
                    <div className="pr-main">
                      <b>{d.role}</b> <span className="tag pr-tag">{L('本專案', 'Project')}</span>
                      {off && <span className="tag pr-off">{L('已停用', 'Disabled')}</span>}
                    </div>
                    <div className="pr-acts">
                      <button
                        type="button"
                        className="btn small"
                        onClick={() => void toggleRole(pj.id, d.key, d.status)}
                      >
                        {off ? L('啟用', 'Enable') : L('停用', 'Disable')}
                      </button>
                      <button
                        type="button"
                        className="btn small danger-outline"
                        onClick={() => void deleteRole(pj.id, d.key)}
                      >
                        {t('刪除')}
                      </button>
                    </div>
                  </div>
                );
              })
            ) : (
              <p className="muted small pr-empty">
                {t(
                  '還沒有本專案角色。按「＋ 跟 AI 討論新角色」，在私訊跟自己的 AI 討論，它會送角色提案卡，你按「建立角色」才生效。',
                )}
              </p>
            )}
          </section>
        );
      })}
    </div>
  );
}

export function AdminTodoSection({
  meId,
  onSelectSection,
}: {
  meId: string;
  onSelectSection: (sec: AdminSectionKey) => void;
}) {
  const joinsQ = useJoinRequests();
  const skillsQ = useSkillsLibrary();
  const invQ = useQuery({
    queryKey: ['admin', 'invites'],
    queryFn: () => api<{ items: InviteItem[] }>('/api/invites'),
  });

  const projects = useProjects().data;
  const now = Math.max(joinsQ.dataUpdatedAt, skillsQ.dataUpdatedAt, invQ.dataUpdatedAt);
  const due = (project: string, at: string) =>
    !!projects && dueForMe(projects.leaders?.[project] ?? [], meId, isAdminOf(projects, meId), at, now);
  const joins = (joinsQ.data ?? []).filter(j => due(j.project, j.createdAt));
  const skills = (skillsQ.data?.items ?? []).filter(s => s.canReview && due(s.project, s.uploadedAt));
  const soonInvites = (invQ.data?.items ?? []).filter(
    i => i.status === '有效' && Date.parse(i.expiresAt) - now < 6 * 3600_000,
  );

  return (
    <div className="pm-card adm-todo">
      <p className="muted small adm-todo-note">
        {L(
          '加入申請也會出現在左側「要你處理」；技能核准和邀請到期只在這裡。',
          'Join requests also appear in "Your to-do" on the left; skill approvals and expiring invites appear only here.',
        )}
      </p>
      {joins.length === 0 && skills.length === 0 && soonInvites.length === 0 ? (
        <p className="muted small pm-pad">
          {L(
            '目前沒有要管理員處理的事。加入申請、要核准的技能、快到期的邀請會出現在這裡。',
            'Nothing needs the admin right now. Join requests, skills awaiting approval and invites about to expire will show up here.',
          )}
        </p>
      ) : (
        <div className="stack">
          {joins.length > 0 && (
            <div className="adm-row">
              <div className="adm-rt">
                <b>{L(`加入申請 ${joins.length} 人`, `${joins.length} join requests`)}</b>
                <span className="muted small">
                  {joins.map(j => `${j.projectName}: ${j.name}`).join('；')}
                </span>
              </div>
              <button type="button" className="btn small" onClick={() => onSelectSection('members')}>
                {L('去核准 ›', 'Review ›')}
              </button>
            </div>
          )}
          {skills.length > 0 && (
            <div className="adm-row">
              <div className="adm-rt">
                <b>{L(`技能待核准 ${skills.length} 個`, `${skills.length} skills pending approval`)}</b>
                <span className="muted small">{skills.map(s => s.name).join('、')}</span>
              </div>
              <button type="button" className="btn small" onClick={() => onSelectSection('skills')}>
                {L('去看 ›', 'View ›')}
              </button>
            </div>
          )}
          {soonInvites.length > 0 && (
            <div className="adm-row">
              <div className="adm-rt">
                <b>{L(`邀請快到期 ${soonInvites.length} 個`, `${soonInvites.length} expiring invites`)}</b>
                <span className="muted small">{soonInvites.map(i => i.name).join('、')}</span>
              </div>
              <button type="button" className="btn small" onClick={() => onSelectSection('invites')}>
                {L('延長或重發 ›', 'Resend ›')}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
import { projectDisplayName } from '../../../shared/permissions/projects';
