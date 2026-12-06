// 角色技能庫（SkillsView / SkillsModal）；上傳、套用範本、詳情在 shared/ui
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useProjects } from '../../../shared/api/queries';
import { L, t } from '../../../shared/i18n';
import { Modal } from '../../../shared/ui/modal';
import { SkillIntro } from '../../../shared/ui/skill-intro';
import { SkillApply, SkillUpload } from '../../../shared/ui/skill-publish';
import { SkillViewer } from '../../../shared/ui/skill-viewer';
import { filterSkills } from '../logic';
import { useSkillTemplates, useSkillsLibrary } from '../queries';
import { defaultSkillProject } from '../skill-library-logic';
import type { SkillTemplateItem, SkillsLibraryResponse } from '../types';
import { MultiProjectNote, ReviewAlert, SkillBar } from './skill-bar';
import { SkillCard } from './skill-card';
import { SkillEmpty } from './skill-empty';
import { SkillNewDialog } from './skill-new-dialog';

type Dialog =
  | { kind: 'new'; project: string; all?: boolean }
  | { kind: 'upload'; project: string }
  | { kind: 'apply'; project: string; template: SkillTemplateItem };

/** 上次選的專案（舊版 skv.filter，重新整理前都記得）；null＝還沒選，'' 是自己選了「全部」 */
let remembered: string | null = null;
/** 從別頁按「技能庫」進管理頁：預設篩到當時所在的專案 */
export function presetSkillProject(project: string | null) {
  remembered = project;
}

function Library({ data, start }: { data: SkillsLibraryResponse; start: string | null }) {
  const queryClient = useQueryClient();
  const templates = useSkillTemplates().data ?? [];
  const recent = useProjects();
  const visited = recent.data?.items;
  const [chosen, setChosen] = useState(start);
  const choose = (project: string) => {
    remembered = project;
    setChosen(project);
  };
  const [query, setQuery] = useState('');
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [looking, setLooking] = useState('');
  const { projects, items } = data;
  if (chosen === null && recent.isPending) return <p className="muted small sk-pad">{t('載入中…')}</p>;

  const known = chosen === '' || projects.some(p => p.id === chosen);
  const filter = chosen !== null && known ? chosen : defaultSkillProject(projects, visited ?? []);
  const inView = projects.filter(p => !filter || p.id === filter);
  const shown = filterSkills(items, filter, query);
  const uploadable = projects.find(p => p.id === filter && p.canUpload) ?? projects.find(p => p.canUpload);
  const empty = query.trim()
    ? []
    : inView.filter(p => p.canUpload && !items.some(s => s.project === p.id && s.status !== 'removed'));
  const close = () => setDialog(null);

  return (
    <div className="sk-view" data-testid="skills-view">
      <SkillIntro />
      <SkillBar
        projects={projects}
        items={items}
        filter={filter}
        query={query}
        onFilter={choose}
        onQuery={setQuery}
        onNew={uploadable && (() => setDialog({ kind: 'new', project: uploadable.id }))}
      />
      <MultiProjectNote projects={inView} />
      <ReviewAlert
        items={items.filter(s => s.canReview && (!filter || s.project === filter))}
        onOpen={setLooking}
      />
      <div className="sk-grid">
        {shown.map(s => (
          <SkillCard
            key={s.skillId}
            skill={s}
            project={projects.find(p => p.id === s.project)}
            onOpen={() => setLooking(s.skillId)}
          />
        ))}
        {/* 「全部」時只出一張空專案卡，其餘列名字 */}
        {empty.slice(0, 1).map(p => (
          <SkillEmpty
            key={p.id}
            project={p}
            more={filter ? [] : empty.slice(1)}
            templates={templates}
            onTemplate={template => setDialog({ kind: 'apply', project: p.id, template })}
            onUpload={() => setDialog({ kind: 'upload', project: p.id })}
            onBrowse={() => setDialog({ kind: 'new', project: p.id, all: true })}
            onFilter={choose}
          />
        ))}
        {!shown.length && !empty.length && (
          <p className="muted">{t(query.trim() ? '沒有符合的技能。' : '目前沒有技能。')}</p>
        )}
      </div>

      {dialog?.kind === 'new' && (
        <SkillNewDialog
          projects={projects.filter(p => p.canUpload)}
          items={items}
          templates={templates}
          initialProject={dialog.project}
          all={dialog.all}
          onApply={(template, project) => setDialog({ kind: 'apply', project, template })}
          onUpload={project => setDialog({ kind: 'upload', project })}
          onClose={close}
        />
      )}
      {dialog?.kind === 'upload' && <SkillUpload initialProject={dialog.project} onClose={close} />}
      {dialog?.kind === 'apply' && (
        <SkillApply template={dialog.template} initialProject={dialog.project} onClose={close} />
      )}
      {looking && (
        <SkillViewer
          skillId={looking}
          onClose={() => {
            setLooking('');
            void queryClient.invalidateQueries({ queryKey: ['skills-library'] });
          }}
        />
      )}
    </div>
  );
}

/** initialProject：彈窗指定的專案（'' 是沒指定）；管理頁不傳，沿用上次選的 */
export function SkillsView({ initialProject }: { initialProject?: string }) {
  const { data, error } = useSkillsLibrary();
  if (error) return <p className="error">{(error as Error).message}</p>;
  if (!data) return <p className="muted small sk-pad">{t('載入中…')}</p>;
  const start = initialProject === undefined ? remembered : initialProject || null;
  return <Library data={data} start={start} />;
}

export function SkillsModal({
  initialProject = '',
  onClose,
}: {
  initialProject?: string;
  onClose: () => void;
}) {
  return (
    <Modal
      title={t('技能')}
      sub={L(
        '所有成員都看得到自己專案的技能；AI 的主人在「我的 AI › 技能」同步後才會裝到 AI 的電腦。',
        'Members see the skills of their projects; they are installed after the AI owner syncs under My AIs › Skills.',
      )}
      size="wide"
      onClose={onClose}
    >
      <SkillsView initialProject={initialProject} />
    </Modal>
  );
}
