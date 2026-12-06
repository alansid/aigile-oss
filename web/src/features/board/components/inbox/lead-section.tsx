// 你負責的專案：加入申請、技能核准
import { useState } from 'react';
import { api } from '../../../../shared/api/api';
import { useParticipants, useProjects } from '../../../../shared/api/queries';
import { L, t } from '../../../../shared/i18n';
import { oneLine, type JoinRequest, type SkillReview, type Todo } from '../../../../shared/todo';
import { confirmDialog } from '../../../../shared/ui/confirm';
import { toast } from '../../../../shared/ui/toast';
import { agoText } from '../../format';
import type { InboxWrites } from '../../inbox-queries';
import type { InboxActions } from '../../inbox-types';
import { ReasonModal } from '../reason-modal';

export function LeadSection({ joins, skills, meId, todo, writes, actions }: Props) {
  const leaders = useProjects().data?.leaders ?? {};
  const people = useParticipants().data ?? [];
  const [rejecting, setRejecting] = useState<JoinRequest | null>(null);
  if (!joins.length && !skills.length) return null;
  const mine = [...new Set([...joins.map(j => j.project), ...skills.map(k => k.project)])].filter(p =>
    leaders[p]?.includes(meId),
  );
  /** 管理員看到的：leader 超過 1 天沒處理 */
  const late = (project: string) => {
    const others = (leaders[project] ?? []).filter(id => id !== meId);
    if (leaders[project]?.includes(meId) || !others.length) return null;
    const names = others.map(id => people.find(p => p.participantId === id)?.name).filter(Boolean);
    return (
      <>
        <span className="pill-tag yellow">{t(`專案負責人 ${names.join('、')} 還沒處理`)}</span>{' '}
      </>
    );
  };
  async function approveSkill(k: SkillReview) {
    const scripts = k.scripts ? t(`含腳本 ${k.scripts} 個。`) : '';
    const ok = await confirmDialog({
      title: t(`核准「${k.name}」v${k.version} 上架？`),
      confirmText: t('核准上架'),
      message: t(
        `${scripts}上架後會發給「${todo.projects.name(k.project)}」指定的 AI；含腳本的還要每台 AI 的主人允許才會裝。沒看過內容的話，先按「看內容」。`,
      ),
    });
    if (!ok) return;
    try {
      await api(`/api/skills/${encodeURIComponent(k.skillId)}/review`, {
        method: 'POST',
        body: { action: 'approve', note: '' },
      });
      toast(L(`已核准「${k.name}」`, `Approved "${k.name}"`));
    } catch (err) {
      toast((err as Error).message);
    }
    await writes.refresh();
  }

  return (
    <section className="wsugg wlead">
      <div className="wsugg-head">
        <span className="wdot" />
        <h3>{mine.length ? t('👑 你負責的專案') : t('🛡 專案待處理')}</h3>
        <span className="wcount ora">{joins.length + skills.length}</span>
      </div>
      <p className="muted small wlead-note">
        {mine.length
          ? t(
              `你是「${mine.map(todo.projects.name).join('、')}」的 leader，這些由你處理；超過 1 天沒處理，會提醒管理員。`,
            )
          : t('專案沒有 leader，或 leader 超過 1 天沒處理的，會出現在這裡；你也可以直接處理。')}
      </p>
      {joins.map(j => (
        <div key={j.id} className="sugg-row lead-row" data-join-row={j.id}>
          <span className="lead-ic" aria-hidden="true">
            🙋
          </span>
          <div className="sugg-main">
            <b>{t(`加入申請：${j.name}`)}</b>
            <span className="muted small">
              {late(j.project)}
              <span>{t(`想加入「${j.projectName}」`)}</span> · <span>{agoText(j.createdAt)}</span>
              {j.note && ` · 「${oneLine(j.note, 60)}」`}
            </span>
          </div>
          <div className="sugg-actions">
            <button type="button" className="btn small" data-lead-jno={j.id} onClick={() => setRejecting(j)}>
              {L('拒絕', 'Reject')}
            </button>
            <button
              type="button"
              className="btn small primary"
              data-join-review={j.project}
              onClick={() => actions.joinReview(j.project)}
            >
              {L('核准', 'Approve')}
            </button>
          </div>
        </div>
      ))}
      {skills.map(k => (
        <div key={k.skillId} className="sugg-row lead-row" data-skrev-row={k.skillId}>
          <span className="lead-ic" aria-hidden="true">
            🧩
          </span>
          <div className="sugg-main">
            <b>{t(`技能待核准：${k.name}`)}</b>
            <span className="muted small">
              {late(k.project)}
              <span>{todo.projects.name(k.project)}</span> ·{' '}
              {!!k.scripts &&
                `${L(`含腳本 ${k.scripts} 個`, `${k.scripts} script${k.scripts > 1 ? 's' : ''}`)} · `}
              {L(`${k.uploadedBy?.name || ''}上傳`, `uploaded by ${k.uploadedBy?.name || ''}`)} ·{' '}
              <span>{agoText(k.uploadedAt)}</span>
            </span>
          </div>
          <div className="sugg-actions">
            <button
              type="button"
              className="btn small"
              data-lead-skview={k.skillId}
              onClick={() => actions.skills(k.project)}
            >
              {L('看內容', 'View')}
            </button>
            <button
              type="button"
              className="btn small primary"
              data-lead-skok={k.skillId}
              onClick={() => void approveSkill(k)}
            >
              {L('核准', 'Approve')}
            </button>
          </div>
        </div>
      ))}
      {rejecting && (
        <ReasonModal
          onClose={() => setRejecting(null)}
          request={{
            title: t(`拒絕 ${rejecting.name} 的申請`),
            label: t('原因（申請人會看到，200 字內）'),
            placeholder: t('例：目前人夠了，下個月再開放'),
            confirm: t('拒絕'),
            emptyText: t('請寫一句原因'),
            maxLength: 200,
            ids: { input: 'jr-reason', button: 'data-jx' },
            danger: true,
            submit: async reason => {
              await api(`/api/join-requests/${encodeURIComponent(rejecting.id)}/reject`, {
                method: 'POST',
                body: { reason },
              });
              toast(t(`已拒絕 ${rejecting.name}，原因會通知他`));
              await writes.refresh();
            },
          }}
        />
      )}
    </section>
  );
}
interface Props {
  joins: JoinRequest[];
  skills: SkillReview[];
  meId: string;
  todo: Todo;
  writes: InboxWrites;
  actions: InboxActions;
}
