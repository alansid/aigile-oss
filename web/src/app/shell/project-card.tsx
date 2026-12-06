// 專案內側欄頂端：「‹ 總覽」＋專案名＋⇅ 切換
import { useState } from 'react';
import { NewProjectModal } from '../../features/admin/components/project-modals';
import { useStartProject } from '../../shared/todo';
import { L, t } from '../../shared/i18n';
import type { MyProjects } from '../../shared/permissions/projects';
import { Menu, MenuItem } from '../../shared/ui/menu';
import { ProjectIcon } from '../../shared/ui/project-icon';
import type { ShellRoute } from './use-route';

interface Props {
  projects: MyProjects;
  route: ShellRoute;
  counts: Record<string, number>;
}
export function ProjectCard({ projects, route, counts }: Props) {
  const [newProject, setNewProject] = useState(false);
  const start = useStartProject();
  const v = route.view;
  const label = (id: string) => (id === 'cross' ? t('跨專案頻道') : projects.name(id));
  return (
    <div className="ph-card">
      <ProjectIcon id={v} projects={projects} />
      <span className="ph-name">
        <button type="button" className="ph-back in-card" onClick={() => route.setView('hub')}>
          {t('‹ 總覽')}
        </button>
        <b>{label(v)}</b>
      </span>
      {v !== 'cross' && projects.mine.includes(v) && (
        <button
          type="button"
          className="ph-gear"
          data-pset={v}
          title={L('專案設定', 'Project settings')}
          aria-label={L('專案設定', 'Project settings')}
          onClick={() => route.goTo({ view: v, page: 'settings', section: 'basics' })}
        >
          <span aria-hidden="true">⚙</span>
        </button>
      )}
      <Menu
        label={t('切換專案')}
        className="ps-list"
        trigger={
          <button type="button" className="ps-btn ph-swap" aria-label={t('切換專案')} title={t('切換專案')}>
            <span className="swap-arrow">⇅</span>
            <ProjectIcon id={v} projects={projects} size={32} />
          </button>
        }
      >
        <ul role="none">
          {[...projects.mine, 'cross'].map(id => (
            <MenuItem key={id} asChild onSelect={() => route.setView(id)}>
              <li aria-current={id === v} aria-selected={id === v}>
                <span>{label(id)}</span>
                {!!counts[id] && (
                  <span
                    className="ps-count"
                    aria-label={L(`要你處理 ${counts[id]} 件`, `${counts[id]} need you`)}
                  >
                    {counts[id]}
                  </span>
                )}
              </li>
            </MenuItem>
          ))}
          {start.may && (
            <MenuItem onSelect={() => setNewProject(true)}>
              {start.requestOnly ? L('申請建立專案', 'Request a project') : L('新增專案', 'New project')}
            </MenuItem>
          )}
          {(projects.isAdmin || projects.leads.length > 0) && (
            <MenuItem onSelect={() => route.goTo({ view: 'hub', page: 'perm', section: 'projects' })}>
              {L('管理專案', 'Manage projects')}
            </MenuItem>
          )}
        </ul>
      </Menu>
      {newProject && <NewProjectModal requestOnly={start.requestOnly} onClose={() => setNewProject(false)} />}
    </div>
  );
}
