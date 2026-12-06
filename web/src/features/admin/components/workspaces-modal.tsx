import { Fragment, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../../../shared/api/api';
import { keys } from '../../../shared/api/keys';
import { sessionStore, WORKSPACE_KEY } from '../../../shared/auth/store';
import { L, t } from '../../../shared/i18n';
import { useLiveStatus } from '../../../shared/live/live-provider';
import { confirmDialog } from '../../../shared/ui/confirm';
import { Modal } from '../../../shared/ui/modal';
import { Select } from '../../../shared/ui/select';
import { toast } from '../../../shared/ui/toast';
import { AttachmentRetentionSettings } from './attachment-retention-settings';
import type { WorkspacesRes } from '../types';

interface RosterMember {
  participantId: string;
  name: string;
  shortCode?: string;
  status?: string;
  isOnline?: boolean;
  memberType: 'human' | 'ai';
  ownerName?: string;
  workspaceRole?: string;
  platformRole?: string;
  memberships?: { projectName?: string; project: string; role: string; title?: string }[];
}

interface RequestItem {
  id?: string;
  requestId?: string;
  name: string;
  status: string;
  reason?: string;
  canWithdraw?: boolean;
  requesterId?: string;
}

export function WorkspacesModal({
  meId,
  onClose,
  onOpenInvite,
  onOpenNewProject,
}: {
  meId: string;
  onClose: () => void;
  onOpenInvite: () => void;
  onOpenNewProject: (requestOnly: boolean) => void;
}) {
  const qc = useQueryClient();
  const [subModal, setSubModal] = useState<'roster' | 'requests' | null>(null);
  const [newWsName, setNewWsName] = useState('');
  const [addMemberId, setAddMemberId] = useState('');
  const [error, setError] = useState('');

  const q = useQuery({
    queryKey: ['workspaces', 'modal'],
    queryFn: async () => {
      const [available, policy] = await Promise.all([
        api<WorkspacesRes>('/api/workspaces'),
        api<{ createProjects: string; canManage?: boolean }>('/api/workspace/settings'),
      ]);
      return { available, policy };
    },
  });

  if (subModal === 'roster') {
    return <WorkspaceRosterModal meId={meId} onClose={() => setSubModal(null)} />;
  }
  if (subModal === 'requests') {
    return <ProjectRequestsModal meId={meId} onClose={() => setSubModal(null)} />;
  }

  const available = q.data?.available;
  const policy = q.data?.policy;
  const current = available?.items.find(w => w.id === available.currentWorkspaceId);
  const manage = policy?.canManage ?? current?.role === 'admin';
  const submitRequest = !manage && policy?.createProjects === 'approval';
  const canStart = manage || ['members', 'approval'].includes(policy?.createProjects ?? '');

  async function switchWorkspace(id: string) {
    sessionStore.set(WORKSPACE_KEY, id);
    location.assign('/hub');
  }

  async function createWorkspace(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      await api('/api/workspaces', { method: 'POST', body: { name: newWsName.trim() } });
      setNewWsName('');
      await qc.invalidateQueries({ queryKey: ['workspaces', 'modal'] });
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function addWorkspaceMember(e: React.FormEvent) {
    e.preventDefault();
    if (!current) return;
    setError('');
    try {
      await api(`/api/workspaces/${encodeURIComponent(current.id)}/members`, {
        method: 'POST',
        body: { participantId: addMemberId.trim() },
      });
      setAddMemberId('');
      toast(L('已加入工作區', 'Added to workspace'));
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function changePolicy(createProjects: string) {
    setError('');
    try {
      await api('/api/workspace/settings', { method: 'PUT', body: { createProjects } });
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['workspaces', 'modal'] }),
        qc.invalidateQueries({ queryKey: keys.projectCreationPolicy() }),
      ]);
      toast(L('已儲存', 'Saved'));
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <Modal onClose={onClose} title={L('工作區', 'Workspaces')} size="form">
      {q.isLoading ? (
        <p className="muted">{t('載入中…')}</p>
      ) : q.error ? (
        <p className="error">{(q.error as Error).message}</p>
      ) : (
        <div className="stack">
          {available?.items.map(w => (
            <div key={w.id} className="settings-detail">
              <b>{w.name}</b>
              {w.id === available.currentWorkspaceId ? (
                <span>{L('目前工作區', 'Current workspace')}</span>
              ) : (
                <button
                  type="button"
                  className="btn small"
                  data-switch-workspace={w.id}
                  onClick={() => void switchWorkspace(w.id)}
                >
                  {L('切換', 'Switch')}
                </button>
              )}
            </div>
          ))}
          {available?.canCreate && (
            <form className="row" onSubmit={e => void createWorkspace(e)}>
              <label>
                {L('新工作區名稱', 'New workspace name')}
                <input required value={newWsName} onChange={e => setNewWsName(e.target.value)} />
              </label>
              <button type="submit" className="btn">
                {L('建立工作區', 'Create workspace')}
              </button>
            </form>
          )}
          {manage && current && current.id !== 'default' && (
            <form className="row" onSubmit={e => void addWorkspaceMember(e)}>
              <label>
                {L('成員 ID', 'Member ID')}
                <input required value={addMemberId} onChange={e => setAddMemberId(e.target.value)} />
              </label>
              <button type="submit" className="btn">
                {L('加入工作區成員', 'Add workspace member')}
              </button>
            </form>
          )}
          {manage && (
            <div className="row">
              <button type="button" className="btn" onClick={onOpenInvite}>
                {L('邀請成員', 'Invite members')}
              </button>
              <button type="button" className="btn" onClick={() => setSubModal('roster')}>
                {L('工作區名冊', 'Workspace roster')}
              </button>
            </div>
          )}
          {manage && <AttachmentRetentionSettings />}
          <h3>{L('建立專案', 'Project creation')}</h3>
          <div className="field">
            <span className="field-label">{L('建案政策', 'Project creation policy')}</span>
            <Select
              label={L('建案政策', 'Project creation policy')}
              value={policy?.createProjects ?? 'admins'}
              disabled={!manage}
              options={[
                { value: 'members', label: L('成員可建立', 'Members can create'), keep: true },
                { value: 'approval', label: L('成員需申請', 'Approval required'), keep: true },
                { value: 'admins', label: L('僅管理員', 'Admins only'), keep: true },
              ]}
              onChange={v => void changePolicy(v)}
            />
          </div>
          <div className="row">
            {canStart && (
              <button type="button" className="btn primary" onClick={() => onOpenNewProject(submitRequest)}>
                {submitRequest ? L('申請建立專案', 'Request a project') : L('建立專案', 'Create project')}
              </button>
            )}
            <button
              type="button"
              className="btn"
              data-project-requests=""
              onClick={() => setSubModal('requests')}
            >
              {L('建案申請紀錄', 'Project requests')}
            </button>
          </div>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </div>
      )}
    </Modal>
  );
}

function WorkspaceRosterModal({ meId, onClose }: { meId: string; onClose: () => void }) {
  const qc = useQueryClient();
  const [linkTarget, setLinkTarget] = useState<{ id: string; name: string } | null>(null);
  const q = useQuery({
    queryKey: ['workspace', 'roster-full'],
    queryFn: () =>
      api<{
        members: RosterMember[];
        can: { assignWorkspaceAdmin?: boolean; assignPlatformAdmin?: boolean; removeMember?: boolean };
      }>('/api/roster'),
  });

  if (linkTarget) {
    return (
      <DirectoryLinkModal
        participantId={linkTarget.id}
        name={linkTarget.name}
        onClose={() => setLinkTarget(null)}
      />
    );
  }

  async function setRank(id: string, kind: 'workspace-role' | 'platform-role', role: string) {
    try {
      await api(`/api/participants/${encodeURIComponent(id)}/${kind}`, {
        method: 'PUT',
        body: { role },
      });
      await qc.invalidateQueries({ queryKey: ['workspace', 'roster-full'] });
    } catch (err) {
      toast((err as Error).message);
    }
  }

  async function removeMember(m: RosterMember) {
    const ok = await confirmDialog({
      title: L('移出工作區？', 'Remove from workspace?'),
      message: m.name,
      danger: true,
    });
    if (!ok) return;
    try {
      await api(`/api/participants/${encodeURIComponent(m.participantId)}/remove`, {
        method: 'POST',
        body: {},
      });
      await qc.invalidateQueries({ queryKey: ['workspace', 'roster-full'] });
    } catch (err) {
      toast((err as Error).message);
    }
  }

  return (
    <Modal onClose={onClose} title={L('工作區名冊', 'Workspace roster')} size="wide">
      {q.isLoading ? (
        <p className="muted">{t('載入中…')}</p>
      ) : (
        <div className="stack">
          {(q.data?.members ?? []).map(m => (
            <section key={m.participantId} className="settings-detail" data-person={m.participantId}>
              <div>
                <b>{m.name}</b> <small>{m.shortCode || ''}</small>
                <small data-person-status="">
                  {m.status === 'active' ? L('已啟用', 'Active') : m.status || ''}
                  {typeof m.isOnline === 'boolean' &&
                    ` · ${m.isOnline ? L('在線', 'Online') : L('離線', 'Offline')}`}
                </small>
                {m.memberType === 'ai' && (
                  <p>
                    {L('所屬人類', 'Owner')} <span data-nt="">{m.ownerName || ''}</span>
                  </p>
                )}
                {!!m.memberships?.length && (
                  <p>
                    {m.memberships.map((x, i) => (
                      <Fragment key={i}>
                        {i > 0 && <br />}
                        <span data-nt="">{x.projectName || x.project}</span> · {x.role} {x.title || ''}
                      </Fragment>
                    ))}
                  </p>
                )}
              </div>
              {q.data?.can.assignWorkspaceAdmin && m.memberType === 'human' && (
                <span data-rank="workspaceRole">
                  <Select
                    label={L('工作區角色', 'Workspace role')}
                    value={m.workspaceRole || 'member'}
                    options={[
                      { value: 'member', label: L('成員', 'Member'), keep: true },
                      { value: 'admin', label: L('管理員', 'Admin'), keep: true },
                    ]}
                    onChange={v => void setRank(m.participantId, 'workspace-role', v)}
                  />
                </span>
              )}
              {q.data?.can.assignPlatformAdmin && m.memberType === 'human' && (
                <Select
                  label={L('平台角色', 'Platform role')}
                  value={m.platformRole || 'none'}
                  options={[
                    { value: 'none', label: L('無', 'None'), keep: true },
                    { value: 'admin', label: L('管理員', 'Admin'), keep: true },
                  ]}
                  onChange={v => void setRank(m.participantId, 'platform-role', v)}
                />
              )}
              {q.data?.can.removeMember && m.memberType === 'human' && m.participantId !== meId && (
                <button type="button" className="btn small" onClick={() => void removeMember(m)}>
                  {L('移出工作區…', 'Remove from workspace…')}
                </button>
              )}
              {q.data?.can.assignPlatformAdmin && m.memberType === 'human' && (
                <button
                  type="button"
                  className="btn small"
                  onClick={() => setLinkTarget({ id: m.participantId, name: m.name })}
                >
                  {L('連結公司身分', 'Link company identity')}
                </button>
              )}
            </section>
          ))}
        </div>
      )}
    </Modal>
  );
}

function DirectoryLinkModal({
  participantId,
  name,
  onClose,
}: {
  participantId: string;
  name: string;
  onClose: () => void;
}) {
  const [login, setLogin] = useState('');
  const [found, setFound] = useState<{ id: string; displayName: string } | null>(null);
  const [error, setError] = useState('');

  async function search(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setFound(null);
    try {
      const id = await api<{ id: string; displayName: string }>(
        '/api/platform/directory-identity?login=' + encodeURIComponent(login.trim()),
      );
      setFound(id);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function confirmLink() {
    if (!found) return;
    try {
      await api(`/api/participants/${encodeURIComponent(participantId)}/directory-identity`, {
        method: 'PUT',
        body: { directoryId: found.id },
      });
      toast(L('已連結公司身分', 'Company identity linked'));
      onClose();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <Modal onClose={onClose} title={L('連結公司身分', 'Link company identity')}>
      <div className="stack">
        <p>{name}</p>
        <form className="stack" onSubmit={e => void search(e)}>
          <label>
            {L('公司登入名稱', 'Company sign-in name')}
            <input
              maxLength={256}
              required
              value={login}
              onChange={e => {
                setLogin(e.target.value);
                setFound(null);
                setError('');
              }}
            />
          </label>
          <button type="submit" className="btn">
            {L('查詢身分', 'Find identity')}
          </button>
        </form>
        {found && (
          <div>
            <p>
              {found.displayName} · {found.id}
            </p>
            <button type="button" className="btn primary" onClick={() => void confirmLink()}>
              {L('確認連結', 'Confirm link')}
            </button>
          </div>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}

function requestStatus(status: string) {
  return (
    new Map([
      ['pending', L('待審核', 'Pending')],
      ['approved', L('已核准', 'Approved')],
      ['rejected', L('已拒絕', 'Rejected')],
      ['withdrawn', L('已撤回', 'Withdrawn')],
      ['cancelled', L('已取消', 'Cancelled')],
    ]).get(status) ?? status
  );
}

export function ProjectRequestsModal({
  meId,
  initialRequestId,
  mine = false,
  onClose,
}: {
  meId: string;
  initialRequestId?: string;
  mine?: boolean;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(initialRequestId ?? null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const actionInFlight = useRef(false);

  const { sseConnected } = useLiveStatus();
  const listQ = useQuery({
    queryKey: [...keys.projectRequests(), 'history', mine],
    refetchInterval: sseConnected ? 60_000 : 10_000,
    queryFn: () =>
      api<{ items: RequestItem[]; canReview?: boolean }>(
        mine ? '/api/project-creation-requests?scope=mine' : '/api/project-creation-requests',
      ),
  });

  const detailQ = useQuery({
    queryKey: [...keys.projectRequests(), 'detail', selectedId],
    queryFn: () => api<RequestItem>(`/api/project-creation-requests/${encodeURIComponent(selectedId!)}`),
    enabled: !!selectedId,
  });

  function showList() {
    setSelectedId(null);
    setError('');
    setReason('');
  }

  async function act(action: 'approve' | 'reject' | 'withdraw') {
    if (!selectedId || actionInFlight.current) return;
    actionInFlight.current = true;
    setSaving(true);
    setError('');
    try {
      await api(`/api/project-creation-requests/${encodeURIComponent(selectedId)}/${action}`, {
        method: 'POST',
        body: action === 'withdraw' ? {} : { reason: reason.trim() },
      });
      await Promise.all([
        qc.invalidateQueries({ queryKey: keys.projectRequests() }),
        qc.invalidateQueries({ queryKey: keys.projects() }),
      ]);
      showList();
    } catch (err) {
      if (err instanceof ApiError && (err.code === 'REQUEST_DECIDED' || err.status === 403)) {
        showList();
        await qc.invalidateQueries({ queryKey: keys.projectRequests() });
      } else {
        setError((err as Error).message);
      }
    } finally {
      actionInFlight.current = false;
      setSaving(false);
    }
  }

  return (
    <Modal onClose={onClose} title={L('建案申請紀錄', 'Project requests')} size="wide">
      {selectedId ? (
        detailQ.isLoading ? (
          <p className="muted">{t('載入中…')}</p>
        ) : detailQ.data ? (
          <div className="stack">
            <h3>{detailQ.data.name}</h3>
            <p>{detailQ.data.reason || ''}</p>
            <b>{requestStatus(detailQ.data.status)}</b>
            {detailQ.data.status === 'pending' && (
              <div className="stack">
                <label>
                  {L('審核說明', 'Review note')}
                  <textarea value={reason} onChange={e => setReason(e.target.value)} />
                </label>
                <div className="row">
                  {listQ.data?.canReview && (
                    <>
                      <button
                        type="button"
                        className="btn primary"
                        value="approve"
                        disabled={saving}
                        onClick={() => void act('approve')}
                      >
                        {L('核准', 'Approve')}
                      </button>
                      <button
                        type="button"
                        className="btn"
                        value="reject"
                        disabled={saving}
                        onClick={() => void act('reject')}
                      >
                        {L('拒絕', 'Reject')}
                      </button>
                    </>
                  )}
                  {(detailQ.data.canWithdraw || detailQ.data.requesterId === meId) && (
                    <button
                      type="button"
                      className="btn"
                      value="withdraw"
                      disabled={saving}
                      onClick={() => void act('withdraw')}
                    >
                      {L('撤回申請', 'Withdraw')}
                    </button>
                  )}
                </div>
              </div>
            )}
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <button type="button" className="btn" disabled={saving} onClick={showList}>
              {L('返回清單', 'Back to list')}
            </button>
          </div>
        ) : (
          <div className="stack">
            {detailQ.error && <p role="alert">{detailQ.error.message}</p>}
            <button type="button" className="btn" onClick={showList}>
              {L('\u8fd4\u56de\u6e05\u55ae', 'Back to list')}
            </button>
          </div>
        )
      ) : (
        <div className="stack">
          {(listQ.data?.items ?? []).length ? (
            listQ.data!.items.map(q => {
              const id = q.id || q.requestId || '';
              return (
                <section key={id} className="settings-detail" data-request-row={id}>
                  <div>
                    <b>{q.name}</b> {requestStatus(q.status)}
                    <p>{q.reason || ''}</p>
                  </div>
                  <button
                    type="button"
                    className="btn small"
                    data-request-details=""
                    onClick={() => setSelectedId(id)}
                  >
                    {L('查看', 'View')}
                  </button>
                </section>
              );
            })
          ) : (
            <p className="muted">{L('目前沒有建案申請', 'No project requests')}</p>
          )}
        </div>
      )}
    </Modal>
  );
}
