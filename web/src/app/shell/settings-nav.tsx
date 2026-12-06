// 左側選單最下面的「設定」（取代專案卡上的 ⚙）：跟「文件」隔一條細線；一般成員右邊灰色「只能看」
import { L } from '../../shared/i18n';
import type { MyProjects } from '../../shared/permissions/projects';
import { NavIcon } from '../../shared/ui/icon';
import type { ShellRoute } from './use-route';

export function canSetProject(projects: MyProjects, view: string) {
  return (
    view !== 'hub' &&
    view !== 'cross' &&
    (projects.isAdmin || projects.leads.includes(view) || projects.mine.includes(view))
  );
}

interface Props {
  projects: MyProjects;
  route: ShellRoute;
  /** 手機選單：用 btn 樣式、點了關選單 */
  sheet?: boolean;
  onDone?: () => void;
}
export function SettingsNav({ projects, route, sheet, onDone }: Props) {
  const v = route.view;
  if (!canSetProject(projects, v)) return null;
  const viewOnly = !projects.isAdmin && !projects.leads.includes(v);
  const label = L('設定', 'Settings') + (viewOnly ? L('（只能看）', ' (view only)') : '');
  return (
    <>
      <hr className="nav-sep" />
      <button
        type="button"
        className={sheet ? 'btn' : undefined}
        data-nav-pset
        data-pset={v}
        data-testid="nav-settings"
        aria-label={label}
        title={label}
        aria-current={route.page === 'settings' ? 'page' : undefined}
        onClick={() => {
          route.goTo({ view: v, page: 'settings', section: 'basics' });
          onDone?.();
        }}
      >
        <NavIcon name="settings" /> {L('設定', 'Settings')}
        {viewOnly && <span className="nav-ro">{L('只能看', 'View only')}</span>}
      </button>
      {sheet && <hr className="nav-sep" />}
    </>
  );
}
