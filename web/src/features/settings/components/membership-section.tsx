import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../../../shared/api/api';
import { keys } from '../../../shared/api/keys';
import { useParticipants, useProjects } from '../../../shared/api/queries';
import type { Participant } from '../../../shared/api/types';
import { L, lang, t } from '../../../shared/i18n';
import { confirmDialog } from '../../../shared/ui/confirm';
import { Select } from '../../../shared/ui/select';
import { toast } from '../../../shared/ui/toast';

type MemberP = Participant & {
  status?: string;
  projects?: string[];
  readOnlyIn?: string[];
  projectRoles?: Record<string, string>;
};

interface DraftState {
  included: boolean;
  readOnly: boolean;
}

export function SettingsMembershipSection({
  projectId,
  editable,
  onDirtyChange,
}: {
  projectId: string;
  editable: boolean;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const qc = useQueryClient();
  const partQ = useParticipants();
  const projQ = useProjects();
  const [draft, setDraft] = useState<Record<string, DraftState>>({});
  const [saving, setSaving] = useState(false);

  const projData = projQ.data;
  const allProjects = projData?.items.map(p => p.id) ?? [];
  const crossRoleIds = projData?.crossRoleIds ?? [];
  const leaders = projData?.leaders?.[projectId] ?? [];
  const adminId = projData?.adminId ?? null;

  const people = ((partQ.data ?? []) as MemberP[]).filter(
    p => p.status !== 'disabled' && p.status !== 'deleted' && p.memberType !== 'system',
  );

  const memberIn = (p: MemberP, pj: string) =>
    crossRoleIds.includes(p.participantId) || (p.projects ?? []).includes(pj);
  const roOf = (p: MemberP, pj: string) => (p.readOnlyIn ?? []).includes(pj);

  const selected = (p: MemberP): DraftState =>
    draft[p.participantId] ?? { included: memberIn(p, projectId), readOnly: roOf(p, projectId) };

  const locked = (p: MemberP) =>
    p.participantId === adminId ||
    leaders.includes(p.participantId) ||
    crossRoleIds.includes(p.participantId);

  const canRemove = (p: MemberP) =>
    p.memberType === 'human' || allProjects.some(x => x !== projectId && memberIn(p, x));

  function change(p: MemberP, next: DraftState) {
    setDraft(prev => {
      const copy = { ...prev };
      if (next.included === memberIn(p, projectId) && next.readOnly === roOf(p, projectId)) {
        delete copy[p.participantId];
      } else {
        copy[p.participantId] = next;
      }
      return copy;
    });
  }

  const entries = Object.entries(draft);
  const dirty = editable && entries.length > 0;
  useEffect(() => {
    onDirtyChange(dirty);
    return () => onDirtyChange(false);
  }, [dirty, onDirtyChange]);

  async function save() {
    if (!entries.length) return;
    setSaving(true);
    try {
      const changes = entries.map(([id, next]) => {
        const p = people.find(x => x.participantId === id)!;
        const projects = allProjects.filter(x => (x === projectId ? next.included : memberIn(p, x)));
        const readOnlyIn = projects.filter(x => (x === projectId ? next.readOnly : roOf(p, x)));
        return {
          id,
          ...(next.included !== memberIn(p, projectId) ? { projects } : {}),
          ...(p.memberType === 'human' ? { readOnlyIn } : {}),
        };
      });
      const dry = await api<{
        impact?: { returnedCards?: string[] }[];
        roChanges?: { returnedCards?: string[] }[];
      }>('/api/members/matrix', { method: 'PUT', body: { changes, dryRun: true } });
      const returned = [
        ...new Set([...(dry.impact ?? []), ...(dry.roChanges ?? [])].flatMap(x => x.returnedCards ?? [])),
      ];
      if (returned.length) {
        const ok = await confirmDialog({
          title: L('確認更新成員名單', 'Confirm membership changes'),
          message:
            L('這些工作卡會退回待處理：', 'These cards will return to the queue: ') +
            returned.join('、') +
            L('。之後要自己再指派。', '. You will need to assign them again.'),
          confirmText: L('儲存並退回卡片', 'Save and return cards'),
          danger: true,
        });
        if (!ok) {
          setSaving(false);
          return;
        }
      }
      await api('/api/members/matrix', { method: 'PUT', body: { changes } });
      setDraft({});
      await Promise.all([
        qc.invalidateQueries({ queryKey: keys.participants() }),
        qc.invalidateQueries({ queryKey: keys.projects() }),
      ]);
      toast(L('已儲存', 'Saved'));
    } catch (err) {
      toast((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  const included = people.filter(p => selected(p).included);
  const choices = people.filter(p => !selected(p).included);

  return (
    <div className="stack">
      <div className="settings-members">
        {included.map(p => {
          const ro = selected(p).readOnly;
          const role =
            p.memberType === 'human'
              ? p.projectRoles?.[projectId] || L('未設定', 'Unset')
              : (lang() === 'en' ? p.builtinRoleEn || p.role : p.role) || '';
          return (
            <div key={p.participantId} className="settings-detail">
              <b>{p.name}</b>
              <span>
                {role}
                {ro ? ` · ${L('唯讀', 'View only')}` : ''}
              </span>
              {editable && !locked(p) && (
                <span className="row">
                  {p.memberType === 'human' && (
                    <label className="chk">
                      <input
                        type="checkbox"
                        data-membership-ro={p.participantId}
                        checked={ro}
                        disabled={saving}
                        onChange={e => change(p, { included: true, readOnly: e.target.checked })}
                      />
                      {L('唯讀', 'View only')}
                    </label>
                  )}
                  {canRemove(p) && (
                    <button
                      type="button"
                      className="btn small danger-outline"
                      disabled={saving}
                      onClick={() => change(p, { included: false, readOnly: false })}
                    >
                      {L('移除', 'Remove')}
                    </button>
                  )}
                </span>
              )}
            </div>
          );
        })}
      </div>
      {editable && (
        <div className="settings-member-add field">
          <span className="field-label">{L('加入成員', 'Add member')}</span>
          <Select
            label={L('加入成員', 'Add member')}
            value=""
            disabled={saving}
            options={[
              { value: '', label: L('選擇成員', 'Choose a member'), keep: true },
              ...choices.map(p => ({ value: p.participantId, label: p.name, keep: true })),
            ]}
            onChange={id => {
              const p = people.find(x => x.participantId === id);
              if (p) change(p, { included: true, readOnly: false });
            }}
          />
        </div>
      )}
      {dirty && (
        <div id="project-settings-save" className="row">
          <button
            type="button"
            className="btn primary"
            data-settings-save=""
            disabled={saving}
            onClick={() => void save()}
          >
            {saving ? t('儲存中…') : t('儲存')}
          </button>
          <button type="button" className="btn" disabled={saving} onClick={() => setDraft({})}>
            {t('取消')}
          </button>
        </div>
      )}
    </div>
  );
}
