// 「技能」分頁（舊版 drawAiSkills）
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../../shared/api/api';
import { L, t } from '../../../shared/i18n';
import { confirmDialog } from '../../../shared/ui/confirm';
import { SkillIntro } from '../../../shared/ui/skill-intro';
import { SkillViewer } from '../../../shared/ui/skill-viewer';
import { toast } from '../../../shared/ui/toast';
import type { MyAiItem } from '../types';
import { SkillRow, type AiSkill } from './skill-row';

interface AiSkills {
  items: AiSkill[];
  removed?: string[];
  sync?: { warn?: string } | null;
}
export interface SkillsTabProps {
  ai: MyAiItem;
  projects: string[];
  projectName: (id: string) => string;
  onSync: (aiId: string) => void;
}

export function SkillsTab({ ai, projects, projectName, onSync }: SkillsTabProps) {
  const id = encodeURIComponent(ai.participantId);
  const [looking, setLooking] = useState('');
  const { data, error, refetch } = useQuery({
    queryKey: ['ai-skills', ai.participantId] as const,
    queryFn: () => api<AiSkills>(`/api/my-ais/${id}/skills`),
  });
  if (error) return <p className="error">{error.message}</p>;
  if (!data) return <p className="muted small">{t('載入中…')}</p>;

  async function allow(skillId: string, value: boolean) {
    if (value) {
      const ok = await confirmDialog({
        title: t('允許含腳本的技能？'),
        confirmText: t('允許並同步'),
        message: t(
          '允許後會請 AI 同步，把這一版的腳本放進它的技能資料夾；執行時照它工具本身的權限。新版要重新允許。',
        ),
      });
      if (!ok) return;
    }
    try {
      await api(`/api/my-ais/${id}/skills/${encodeURIComponent(skillId)}`, {
        method: 'PUT',
        body: { allow: value },
      });
    } catch (e) {
      return toast((e as Error).message);
    }
    await refetch();
    if (value) onSync(ai.participantId);
    else toast(t('已收回，按「同步」後會從 AI 的電腦移除'));
  }

  const items = data.items;
  const fresh = items.filter(s => s.state === 'new' && s.installedVersion).length;
  const wait = items.filter(s => s.hasScripts && !s.allowed).length;
  const mine = (ai.projects ?? []).filter(p => projects.includes(p));
  const order = [...new Set(items.map(s => s.project))].sort(
    (a, b) => projects.indexOf(a) - projects.indexOf(b),
  );
  const folder = `${ai.roleKey && ai.roleKey !== 'custom' ? ai.roleKey : 'AI'}_${ai.shortCode ?? ''}`;
  return (
    <>
      <div className="ma-sk-top">
        <span className="ma-sk-sum">
          <b>{L(`技能 ${items.length} 個`, `${items.length} skills`)}</b>
          {!!fresh && <span className="pill-tag yellow">{L(`${fresh} 個有新版`, `${fresh} updates`)}</span>}
          {!!wait && (
            <span className="pill-tag yellow">{L(`${wait} 個等你允許`, `${wait} need your OK`)}</span>
          )}
        </span>
        <button type="button" className="btn primary" onClick={() => onSync(ai.participantId)}>
          {t('同步')}
        </button>
      </div>
      <p className="ma-small ma-sk-note">{t('請 AI 在自己的資料夾同步技能，只裝你允許的。')}</p>
      <SkillIntro short />
      {mine.length > 1 && (
        <p className="small warn-text sk-multi-ai" role="note">
          {L(
            `⚠ 這隻 AI 在 ${mine.length} 個專案（${mine.map(projectName).join('、')}），會拿到每個專案的技能`,
            `⚠ This AI is in ${mine.length} projects (${mine.map(projectName).join(', ')}) and gets every project's skills`,
          )}
        </p>
      )}
      {data.sync?.warn && (
        <p className="small warn-text" role="note">
          ⚠ {t(data.sync.warn)}
        </p>
      )}
      {!items.length && <p className="muted">{t('這隻 AI 所屬的專案還沒有發給它的技能。')}</p>}
      {order.map(project => {
        const list = items.filter(s => s.project === project).sort((a, b) => (a.name < b.name ? -1 : 1));
        return (
          <div key={project}>
            {order.length > 1 && (
              <h4 className="sk-ai-pj">
                {projectName(project)}{' '}
                <span className="muted small">{L(`${list.length} 個技能`, `${list.length} skills`)}</span>
              </h4>
            )}
            {list.map(s => (
              <SkillRow
                key={s.skillId}
                skill={s}
                projectName={projectName}
                onLook={() => setLooking(s.skillId)}
                onAllow={value => void allow(s.skillId, value)}
              />
            ))}
          </div>
        );
      })}
      {!!data.removed?.length && (
        <p className="small">
          {L('● 已下架、同步後會移除：', '● Withdrawn, removed on next sync: ')}
          {data.removed.join(L('、', ', '))}
        </p>
      )}
      {items.some(s => s.kind === 'pack') && (
        <p className="small sk-pack-note">
          {t('技能包要帶參數啟動 Claude Code 才會載入：')}
          <code>
            {'claude --plugin-dir "'}
            {L('<AI 的工作資料夾>', '<AI working folder>')}
            {`\\.aigile\\${folder}\\plugins"`}
          </code>
        </p>
      )}
      {looking && <SkillViewer skillId={looking} onClose={() => setLooking('')} />}
    </>
  );
}
