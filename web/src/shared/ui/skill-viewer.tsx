// 技能詳情：右側抽屜（舊版 skOpenDrawer）——說明、檔案、下面接管理段落
import * as Dialog from '@radix-ui/react-dialog';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../api/api';
import { L, t } from '../i18n';
import { SkillIcon, skillStatus } from './skill-bits';
import { SkillFiles } from './skill-files-view';
import { SkillManage } from './skill-manage';
import { SkillApply, SkillUpload } from './skill-publish';
import type { SkillDetail, SkillLibrary, SkillTemplate } from './skill-types';

const withoutFront = (text: string) => text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '').trim();

function Head({ skill }: { skill: SkillDetail }) {
  const platform = skill.scope === 'platform';
  const library = useQuery({
    queryKey: ['skill-library'] as const,
    queryFn: () => api<SkillLibrary>('/api/skills'),
  });
  const project = library.data?.projects.find(p => p.id === skill.project);
  const to = skill.aiIds?.length
    ? L(`指定 ${skill.aiIds.length} 隻 AI`, `${skill.aiIds.length} chosen AIs`)
    : skill.roles?.length
      ? skill.roles.map(k => project?.roles?.find(o => o.key === k)?.label ?? k).join(L('、', ', '))
      : t('所有 AI');
  const [label, tone] = skillStatus(skill.status);
  return (
    <>
      <SkillIcon name={skill.name} />
      <span className="sk-tt">
        <Dialog.Title asChild>
          <b className="sk-nm">{skill.name}</b>
        </Dialog.Title>
        <span className="muted small">
          <span>{platform ? L('平台共用', 'Shared') : (project?.name ?? skill.project)}</span>
          {!platform && (
            <>
              {' · '}
              <span>{to}</span>
            </>
          )}{' '}
          · v{skill.version}
        </span>
      </span>
      <span className={`pill-tag ${tone}`}>{t(label)}</span>
    </>
  );
}

/** project：從專案技能頁打開共用技能時帶專案代號，詳情就照那個專案的選用來看 */
export function SkillViewer({
  skillId,
  project,
  onClose,
}: {
  skillId: string;
  project?: string;
  onClose: () => void;
}) {
  const {
    data: skill,
    error,
    refetch,
  } = useQuery({
    queryKey: ['skill', skillId, project ?? ''] as const,
    queryFn: () =>
      api<SkillDetail>(
        `/api/skills/${encodeURIComponent(skillId)}${project ? `?project=${encodeURIComponent(project)}` : ''}`,
      ),
    gcTime: 0,
  });
  const body = withoutFront(skill?.files.find(f => f.path === 'SKILL.md')?.text ?? '');
  const [publish, setPublish] = useState<{ template?: SkillTemplate } | null>(null);
  if (publish && skill)
    return publish.template ? (
      <SkillApply template={publish.template} initialProject={skill.project} onClose={onClose} />
    ) : (
      <SkillUpload initialProject={skill.project} onClose={onClose} />
    );
  return (
    <Dialog.Root open onOpenChange={open => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="sk-drawer-wrap" onClick={e => e.target === e.currentTarget && onClose()}>
          <Dialog.Content
            className="sk-drawer"
            aria-describedby={undefined}
            aria-modal="true"
            onInteractOutside={e => e.preventDefault()}
          >
            <div className="sk-dh">
              {skill ? (
                <Head skill={skill} />
              ) : (
                <span className="sk-tt">
                  <Dialog.Title asChild>
                    <b className="sk-nm">{t('技能內容')}</b>
                  </Dialog.Title>
                </span>
              )}
              <button
                type="button"
                className="btn icon modal-x"
                data-skx
                onClick={onClose}
                aria-label={t('關閉')}
                title={t('關閉')}
              >
                ×
              </button>
            </div>
            {error && <p className="error sk-pad">{error.message}</p>}
            {!skill && !error && <p className="muted small sk-pad">{t('載入中…')}</p>}
            {skill && (
              <>
                <div className="sk-sec">
                  <b className="sk-h">
                    {t(skill.kind === 'pack' ? '說明（plugin.json）' : '說明（SKILL.md）')}
                  </b>
                  {skill.description}
                  {body && <div className="sk-skill">{body.slice(0, 1200)}</div>}
                </div>
                <SkillFiles skill={skill} />
                <SkillManage
                  skillId={skillId}
                  skill={skill}
                  reload={refetch}
                  onClose={onClose}
                  onPublish={template => setPublish({ template })}
                />
              </>
            )}
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
