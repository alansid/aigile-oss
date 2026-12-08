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
  /** 上傳到平台共用區 */
  onShared: () => void;
  onClose: () => void;
}

export function SkillNewDialog({ projects, items, templates, initialProject, ...on }: Props) {
  const [chosen, setChosen] = useState(initialProject);
  const [where, setWhere] = useState<'project' | 'shared'>('project');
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
      <fieldset className="sk-where" data-testid="skill-where">
        <legend className="small">{L('放到哪裡', 'Where to put it')}</legend>
        <label className="chk">
          <input
            type="radio"
            name="sk-where"
            checked={where === 'project'}
            onChange={() => setWhere('project')}
          />{' '}
          {L('本專案', 'This project')}{' '}
          <span className="muted small">
            {L('只有這個專案的 AI 會拿到', 'Only this project’s AIs get it')}
          </span>
        </label>
        <label className="chk">
          <input
            type="radio"
            name="sk-where"
            data-sk-where-shared
            checked={where === 'shared'}
            onChange={() => setWhere('shared')}
          />{' '}
          {L('全平台共用', 'Shared across the platform')}{' '}
          <span className="muted small">
            {L(
              '送審由平台管理員核准；上架後各專案都能選用',
              'A platform admin approves it; then every project can pick it',
            )}
          </span>
        </label>
        {where === 'shared' && (
          <p className="note small">
            {L(
              '送審中的共用技能不會發給任何 AI，核准後才能被選用。',
              'A shared skill under review is not sent to any AI until approved.',
            )}
          </p>
        )}
      </fieldset>
      {where === 'shared' ? (
        <div className="sk-new-up">
          <span className="sk-new-ic" aria-hidden="true">
            📄
          </span>
          <span className="sk-new-tx">
            <b>{t('上傳自己的 SKILL.md')}</b>
            <span className="muted small">{t('可以附腳本；含腳本的要核准')}</span>
          </span>
          <button type="button" className="btn small" data-sknew-shared onClick={on.onShared}>
            {t('選檔案')}
          </button>
        </div>
      ) : (
        <>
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
        </>
      )}
    </Modal>
  );
}
