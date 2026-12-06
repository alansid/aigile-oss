import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../../shared/api/api';
import { keys } from '../../../shared/api/keys';
import { L, aiRoleName, t } from '../../../shared/i18n';
import { toast } from '../../../shared/ui/toast';

interface KbCandidate {
  participantId: string;
  name: string;
  role: string;
  builtinRoleEn?: string;
  working?: number;
  standby?: boolean;
  kbSkill?: 'installed' | 'sent' | 'missing';
}

interface KbSettingsRes {
  aiId: string;
  candidates: KbCandidate[];
}

export function SettingsKnowledgeSection({
  projectId,
  editable,
  onGoSkills,
}: {
  projectId: string;
  editable: boolean;
  onGoSkills?: () => void;
}) {
  const qc = useQueryClient();
  const path = `/api/projects/${encodeURIComponent(projectId)}/kb/settings`;
  const q = useQuery({
    queryKey: [...keys.projects(), projectId, 'kb-settings'],
    queryFn: () => api<KbSettingsRes>(path),
  });
  const [picked, setPicked] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  if (q.isLoading) return <p className="muted">{t('載入中…')}</p>;
  if (!q.data) return <p className="error">{(q.error as Error)?.message}</p>;

  const data = q.data;
  const currentId = picked ?? (data.aiId || '');
  const dirty = picked !== null && picked !== (data.aiId || '');

  if (!editable) {
    const cur = data.candidates.find(c => c.participantId === data.aiId)?.name;
    return (
      <div className="settings-detail">
        <b>{L('目前的整理 AI', 'Current curation AI')}</b>
        <span>{cur || L('不自動整理', 'Off')}</span>
      </div>
    );
  }

  const chosen = data.candidates.find(c => c.participantId === currentId);
  const skillState = currentId && chosen?.kbSkill;

  async function save() {
    setSaving(true);
    try {
      await api(path, { method: 'PUT', body: { aiId: currentId } });
      setPicked(null);
      await qc.invalidateQueries({ queryKey: [...keys.projects(), projectId, 'kb-settings'] });
      toast(
        chosen
          ? L(`知識庫整理 AI：${chosen.name}`, `KB curation AI: ${chosen.name}`)
          : L('已關閉知識庫自動整理', 'KB auto-curation off'),
      );
    } catch (err) {
      toast((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="settings-editor stack">
      <p className="muted small">
        {L(
          '文件放進知識庫後，自動開整理卡給這隻 AI，請它寫成知識頁。只能選這個專案裡的 AI。',
          'When a document is added to the knowledge base, a curation card is automatically opened for this AI. Only AIs in this project can be chosen.',
        )}
      </p>
      <div className="kb-ai-list" role="radiogroup" aria-label={L('知識庫整理 AI', 'Knowledge base AI')}>
        {data.candidates.map(c => {
          const sub =
            aiRoleName(c) +
            (c.working
              ? L(` · ${c.working} 張進行中`, ` · ${c.working} in progress`)
              : c.standby
                ? L(' · 待命', ' · standby')
                : '');
          return (
            <label key={c.participantId} className={`kb-ai-opt${currentId === c.participantId ? ' on' : ''}`}>
              <input
                type="radio"
                name="kbai"
                value={c.participantId}
                checked={currentId === c.participantId}
                onChange={() => setPicked(c.participantId)}
              />
              <span>
                <b>{c.name}</b> <span className="muted small">{sub}</span>
              </span>
            </label>
          );
        })}
        <label className={`kb-ai-opt${currentId === '' ? ' on' : ''}`}>
          <input
            type="radio"
            name="kbai"
            value=""
            checked={currentId === ''}
            onChange={() => setPicked('')}
          />
          <span>
            <b>{L('不自動整理', 'Off')}</b>{' '}
            <span className="muted small">
              {L(
                '放進知識庫的文件只抽字、可以搜原文，不會整理成知識頁。',
                'Documents are indexed for search without creating curated pages.',
              )}
            </span>
          </span>
        </label>
      </div>
      {skillState && skillState !== 'installed' && (
        <div className="kb-skill-warn" role="status" aria-live="polite">
          {skillState === 'sent'
            ? L(
                '⚠ 「知識庫整理」技能已發給這隻 AI，還沒裝好。請它的主人在「我的 AI › 🧩 技能」按「同步」。',
                '⚠ The KB curation skill was sent to this AI but not installed yet. Ask its owner to sync under My AI › Skills.',
              )
            : L(
                '⚠ 這隻 AI 還沒有「知識庫整理」技能，整理出來的頁會少很多。',
                '⚠ This AI does not have the KB curation skill yet.',
              )}{' '}
          {onGoSkills && (
            <button type="button" className="link" onClick={onGoSkills}>
              {L('去裝技能 ›', 'Install skill ›')}
            </button>
          )}
        </div>
      )}
      {dirty && (
        <div className="row save-sticky">
          <button
            type="button"
            className="btn primary"
            data-settings-save=""
            disabled={saving}
            onClick={() => void save()}
          >
            {saving ? t('儲存中…') : t('儲存')}
          </button>
          <button type="button" className="btn" disabled={saving} onClick={() => setPicked(null)}>
            {t('取消')}
          </button>
        </div>
      )}
    </div>
  );
}
