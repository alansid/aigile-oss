// 專案內側欄頂端：「‹ 總覽」＋專案名＋⇅ 切換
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
          {(projects.isAdmin || projects.leads.length > 0) && (
            <>
              <li className="ps-sep" role="separator" aria-hidden="true" />
              <MenuItem
                asChild
                onSelect={() => route.goTo({ view: 'hub', page: 'perm', section: 'projects' })}
              >
                <li className="ps-act" data-ps-manage="">
                  {L('管理專案', 'Manage projects')}
                </li>
              </MenuItem>
            </>
          )}
        </ul>
      </Menu>
    </div>
  );
}
