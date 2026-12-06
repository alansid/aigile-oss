// 「＋ 新增技能」：加到哪個專案 → 從範本開始，或上傳自己的（舊版 skOpenNew）
import { useState } from 'react';
import { L, t } from '../../../shared/i18n';
import { Modal } from '../../../shared/ui/modal';
import { Select } from '../../../shared/ui/select';
import type { SkillItem, SkillTemplateItem, SkillsLibraryResponse } from '../types';
import { manyTemplates, TemplateList, type Browse } from './skill-template-list';
import { SearchInput } from '../../../shared/ui/search-input';

type Project = SkillsLibraryResponse['projects'][number];

interface Props {
  projects: Project[];
  items: SkillItem[];
  templates: SkillTemplateItem[];
  initialProject: string;
  /** 從「看全部範本」進來 */
  all?: boolean;
  onApply: (template: SkillTemplateItem, projectId: string) => void;
  onUpload: (projectId: string) => void;
  onClose: () => void;
}

export function SkillNewDialog({ projects, items, templates, initialProject, ...on }: Props) {
  const [chosen, setChosen] = useState(initialProject);
  const [browse, setBrowse] = useState<Browse>({
    query: '',
    category: '',
    all: !!on.all,
    unused: false,
    selected: '',
    peek: [],
  });
  const project = projects.find(p => p.id === chosen) ?? projects[0];
  if (!project) return null;
  const many = manyTemplates(templates);
  const patch = (next: Partial<Browse>) => setBrowse(b => ({ ...b, ...next }));
  const select = (
    <Select
      label={t('加到哪個專案')}
      value={project.id}
      options={projects.map(p => ({ value: p.id, label: p.name, keep: true }))}
      onChange={id => {
        setChosen(id);
        patch({ peek: [] });
      }}
    />
  );
  return (
    <Modal
      title={t('新增技能')}
      size={many ? 'wide sk-new' : 'sk-new'}
      onClose={on.onClose}
      foot={
        <button type="button" className="btn sk-new-cancel" data-skcancel onClick={on.onClose}>
          {t('取消')}
        </button>
      }
    >
      {many ? (
        <div className="sk-new-top">
          <div className="sk-new-pj">
            <span>{t('加到：')}</span>
            {select}
          </div>
          {project.canManage && (
            <SearchInput
              id="sk-new-q"
              className="sk-new-q"
              placeholder={t('找範本：名稱或說明…')}
              aria-label={t('找範本')}
              value={browse.query}
              onValue={query => patch({ query })}
            />
          )}
        </div>
      ) : (
        <div className="field sk-up-step">
          <span>{t('1. 加到哪個專案')}</span>
          {select}
        </div>
      )}
      {!!templates.length && (
        <div id="sk-new-list">
          {project.canManage ? (
            <TemplateList
              templates={templates}
              items={items}
              project={project}
              browse={browse}
              onBrowse={patch}
              onApply={x => on.onApply(x, project.id)}
            />
          ) : (
            <p className="muted small sk-new-note">
              {L(
                `只有${project.name}的專案負責人或管理員能套用範本；你可以上傳自己的 SKILL.md。`,
                `Only leads of ${project.name} or admins can apply templates; you can upload your own SKILL.md.`,
              )}
            </p>
          )}
        </div>
      )}
      <div className="sk-new-or" role="separator">
        <span>{t('或')}</span>
      </div>
      <div className="sk-new-up">
        <span className="sk-new-ic" aria-hidden="true">
          📄
        </span>
        <span className="sk-new-tx">
          <b>{t('上傳自己的 SKILL.md')}</b>
          <span className="muted small">{t('可以附腳本；含腳本的要核准')}</span>
        </span>
        <button type="button" className="btn small" data-sknew-up onClick={() => on.onUpload(project.id)}>
          {t('選檔案')}
        </button>
      </div>
    </Modal>
  );
}
