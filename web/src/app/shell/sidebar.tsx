import { useEffect, useState } from 'react';
import type { Participant } from '../../shared/api/types';
import { store } from '../../shared/auth/store';
import { L, t } from '../../shared/i18n';
import type { MyProjects } from '../../shared/permissions/projects';
import { groupName } from '../../shared/ui/group-name';
import { badgeText, useTeamStatus } from '../../shared/todo';
import { NavIcon } from '../../shared/ui/icon';
import { Modal } from '../../shared/ui/modal';
import { insertMentionInComposer } from '../../shared/mention-insert';
import { Logo } from '../../shared/ui/logo';
import { HubNav } from './hub-nav';
import { ProjectCard } from './project-card';
import type { ShellRoute } from './use-route';

const KEY = 'aigile-sidebar-collapsed';
export const PROJECT_NAV = [
  { page: 'overview', label: '專案首頁', cross: false },
  { page: 'messages', label: '訊息', cross: true },
  { page: 'work', label: '看板', cross: false },
  { page: 'inbox', label: '要你處理', cross: true },
  { page: 'team', label: '團隊', cross: true },
  { page: 'files', label: '文件', cross: true },
] as const;

/** 收合選單；按「[」也行 */
function useCollapsed() {
  const [collapsed, setCollapsed] = useState(() => store.get(KEY) === '1');
  const toggle = () =>
    setCollapsed(was => {
      store.set(KEY, was ? '0' : '1');
      return !was;
    });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (
        e.key !== '[' ||
        e.repeat ||
        e.isComposing ||
        e.ctrlKey ||
        e.altKey ||
        e.metaKey ||
        e.defaultPrevented
      )
        return;
      if (target.isContentEditable || target.closest('input, textarea, select, [role="textbox"]')) return;
      if (!matchMedia('(min-width: 900px)').matches) return;
      e.preventDefault();
      toggle();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);
  return [collapsed, toggle] as const;
}

export function Sidebar({ projects, route, people, counts, adminDirectoryRef }: Props) {
  const [collapsed, toggle] = useCollapsed();
  const hint = collapsed ? L('展開選單', 'Expand menu') : L('收起選單', 'Collapse menu');
  const [presenceOpen, setPresenceOpen] = useState(false);
  const active = people.filter(person => person.status !== 'disabled' && person.memberType !== 'system');
  const team = useTeamStatus().data?.members ?? [];
  const online = active.filter(person => person.memberType === 'human' && person.isOnline).length;
  const working = team.filter(
    person => person.memberType === 'ai' && person.status?.state === 'working',
  ).length;
  const standby = team.filter(
    person => person.memberType === 'ai' && person.isOnline && person.status?.state !== 'working',
  ).length;
  const unconnected = team.filter(person => person.memberType === 'ai' && !person.lastSeenAt).length;
  const lastSeen = new Map(team.map(person => [person.participantId, person.lastSeenAt]));
  const ordered = [...active].sort(
    (a, b) =>
      Number(!!b.isOnline) - Number(!!a.isOnline) ||
      (lastSeen.get(b.participantId) || '').localeCompare(lastSeen.get(a.participantId) || '') ||
      a.name.localeCompare(b.name),
  );
  const inProject = route.view !== 'hub';
  return (
    <aside
      className={`sidebar${collapsed ? ' narrow' : ''}${adminDirectoryRef ? ' has-admin-directory' : ''}`}
      aria-label={t('側欄')}
    >
      {adminDirectoryRef && <div id="admin-directory" ref={adminDirectoryRef} />}
      <div className="side-brand-row">
        <button
          type="button"
          className="side-brand"
          aria-label={t('回我的專案')}
          onClick={() => route.setView('hub')}
        >
          <Logo size={32} />
          <span className="sb-text">
            <b>{groupName}</b>
            <span className="sb-presence">
              <span className="dot on" aria-hidden="true" />
              <span className="sb-presence-text">
                {people.length ? (
                  <>
                    <span className="nw">{L(`人類 ${online} 在線`, `${online} people online`)}</span>
                    <br />
                    <span className="nw">
                      {L(
                        `AI ${working} 在做事、${standby} 待命`,
                        `${working} AIs working, ${standby} standing by`,
                      )}
                    </span>
                    {!!unconnected && (
                      <>
                        <wbr />
                        <span className="nw">
                          {L(`、${unconnected} 還沒接入`, `, ${unconnected} not connected`)}
                        </span>
                      </>
                    )}
                  </>
                ) : (
                  '…'
                )}
              </span>
            </span>
          </span>
        </button>
        <button
          type="button"
          className="btn icon"
          aria-label={L('誰在線上', 'Who is online')}
          title={L('誰在線上', 'Who is online')}
          onClick={() => setPresenceOpen(true)}
        >
          <svg
            className="ui-ico"
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            focusable="false"
          >
            <circle cx="9" cy="9" r="3.5" />
            <path d="M3 20c0-3.5 3-5.5 6-5.5s6 2 6 5.5M16 6a3 3 0 0 1 0 6M18 14.8c2 .7 3 2.500 3 5.2" />
          </svg>
        </button>
        <button
          type="button"
          id="side-toggle"
          data-testid="side-toggle"
          title={hint}
          aria-label={hint}
          aria-expanded={!collapsed}
          aria-keyshortcuts="["
          onClick={toggle}
        >
          {collapsed ? '»' : '«'}
        </button>
      </div>
      {presenceOpen && (
        <Modal title={L('誰在線上', 'Who is online')} onClose={() => setPresenceOpen(false)}>
          <ul className="stack">
            {ordered.map(person => (
              <li key={person.participantId} className="row">
                <b>{person.name}</b>
                {lastSeen.get(person.participantId) && !person.isOnline && (
                  <time className="muted small" dateTime={lastSeen.get(person.participantId) ?? undefined}>
                    {new Date(lastSeen.get(person.participantId)!).toLocaleString()}
                  </time>
                )}
                <span className="muted small">
                  {person.isOnline ? L('在線', 'Online') : L('離線', 'Offline')}
                </span>
                <button
                  type="button"
                  className="btn small"
                  data-mention={person.participantId}
                  onClick={() => {
                    setPresenceOpen(false);
                    if (route.view === 'hub') route.setView('cross');
                    route.setPage('messages');
                    insertMentionInComposer(person.name);
                  }}
                >
                  {L('@ 提及', '@ Mention')}
                </button>
              </li>
            ))}
          </ul>
        </Modal>
      )}
      <div id="desktop-projects" className="proj-switch" aria-label={t('專案')}>
        {inProject ? (
          <ProjectCard projects={projects} route={route} counts={counts} />
        ) : (
          <HubNav projects={projects} route={route} counts={counts} />
        )}
      </div>
      {inProject && (
        <nav id="desktop-navigation" className="side-nav" aria-label={t('主要功能')}>
          {PROJECT_NAV.filter(n => n.cross || route.view !== 'cross').map(n => (
            <button
              key={n.page}
              type="button"
              data-nav={n.page}
              data-testid={`nav-${n.page}`}
              aria-current={route.page === n.page ? 'page' : undefined}
              onClick={() => route.setPage(n.page)}
            >
              <NavIcon name={n.page} />
              {t(n.label)}
              {n.page === 'inbox' && !!counts[route.view] && (
                <>
                  {' '}
                  <span className="badge inbox-badge">{badgeText(counts[route.view]!)}</span>
                </>
              )}
            </button>
          ))}
        </nav>
      )}
    </aside>
  );
}
interface Props {
  adminDirectoryRef?: (node: HTMLDivElement | null) => void;
  projects: MyProjects;
  route: ShellRoute;
  people: Participant[];
  /** 各檢視「要你處理」件數 */
  counts: Record<string, number>;
}
