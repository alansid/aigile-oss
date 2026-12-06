import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { version } from '../../../../package.json';
import {
  AdminInviteModal,
  InviteLinkModal,
  type InviteOut,
} from '../../features/admin/components/invite-modals';
import { NewProjectModal, WorkspacesModal } from '../../features/admin';
import { PersonalSettingsModal } from '../../features/settings';
import { api } from '../../shared/api/api';
import { keys } from '../../shared/api/keys';
import type { Me, Participant } from '../../shared/api/types';
import { logout } from '../../shared/auth/session';
import { L, lang, t, personName } from '../../shared/i18n';
import type { MyProjects } from '../../shared/permissions/projects';
import { Avatar } from '../../shared/ui/avatar';
import { Menu, MenuItem, MenuSeparator } from '../../shared/ui/menu';
import type { ShellRoute } from './use-route';
import { useAskAi } from '../ask-ai';

function Item({ icon, av, onSelect, children, className, testid }: ItemProps) {
  return (
    <MenuItem asChild onSelect={onSelect}>
      <button type="button" className={className} data-testid={testid} data-av={av}>
        {icon && (
          <span className="av-ico" aria-hidden="true">
            {icon}
          </span>
        )}
        {children}
      </button>
    </MenuItem>
  );
}
interface ItemProps {
  icon?: string;
  av?: string;
  onSelect?: () => void;
  children: React.ReactNode;
  className?: string;
  testid?: string;
}

interface Props {
  me: Me;
  person: Participant;
  projects: MyProjects;
  route: ShellRoute;
  myAiCount?: number;
  mobile?: boolean;
}
export function AvatarMenu({ me, person, projects, route, myAiCount: given, mobile }: Props) {
  // 頭像選單只要數量，不載整份名單（舊版 /api/my-ais?count=1）；我的 AI 頁改了名單會一起重讀
  const counted = useQuery({
    queryKey: [...keys.myAis(), 'count'],
    queryFn: () => api<{ count: number }>('/api/my-ais?count=1'),
    enabled: me.memberType === 'human' && given == null,
    staleTime: 60_000,
  });
  const myAiCount = given ?? counted.data?.count;
  const [personal, setPersonal] = useState<'last' | 'me' | null>(null);
  const askAi = useAskAi(me, route, projects);
  const [showWorkspaces, setShowWorkspaces] = useState(false);
  const [showInvite, setShowInvite] = useState(false);
  const [inviteLink, setInviteLink] = useState<InviteOut | null>(null);
  const [newProjReq, setNewProjReq] = useState<boolean | null>(null);

  const projectRole = projects.mine.includes(route.view)
    ? (me.projectRoles?.[route.view] ?? person.projectRoles?.[route.view])
    : me.role;
  const roleName = projectRole || t('未設定角色');
  const roleLines = projects.isAdmin
    ? [L(`${t('管理員')}（本人）`, `${t('管理員')} (you)`), roleName]
    : [L(`${roleName}（本人）`, `${roleName} (you)`)];
  const trigger = (
    <button
      type="button"
      className={mobile ? 'av-btn m-av' : 'av-btn'}
      data-testid="avatar-button"
      aria-label={t(`${me.name} 的個人選單`)}
    >
      <Avatar of={person} />
    </button>
  );
  const other = lang() === 'en' ? 'zh' : 'en';
  return (
    <>
      <Menu id="av-menu" trigger={trigger} label={t('個人選單')} className="av-menu">
        <Item className="av-head" onSelect={() => setPersonal('me')}>
          <Avatar of={person} />
          <span className="av-head-txt">
            <b>{personName(me.name)}</b>
            {roleLines.map(line => (
              <span key={line} className="muted small">
                {line}
              </span>
            ))}
          </span>
          <span className="av-head-go" aria-hidden="true">
            ›
          </span>
        </Item>
        <Item icon="⚙️" onSelect={() => setPersonal('last')}>
          {t('個人設定')}
          <span className="muted small">{t('裝置、登入碼')}</span>
        </Item>
        <Item icon="🤖" testid="menu-myai" av="myai" onSelect={() => route.goTop('myai')}>
          {t('我的 AI')}
          {myAiCount != null && (
            <span className="av-n" title={t('你名下的 AI 數')}>
              {myAiCount}
            </span>
          )}
        </Item>
        {(projects.isAdmin || projects.leads.length > 0) && (
          <>
            <MenuSeparator className="av-sep" />
            <div className="av-group" aria-hidden="true">
              {t('管理')}
            </div>
            <Item icon="⚙️" av="admin" onSelect={() => route.goTop('perm')}>
              {t('管理員設定')}
            </Item>
          </>
        )}
        <MenuSeparator className="av-sep" />
        <div className="av-group" aria-hidden="true">
          {t('平台')}
        </div>
        <Item icon="🏢" av="workspaces" onSelect={() => setShowWorkspaces(true)}>
          {L('工作區', 'Workspaces')}
        </Item>
        <Item icon="📜" onSelect={() => route.goTop('releases')}>
          {t('版本紀錄')}
          <span className="muted small">v{version}</span>
        </Item>
        <MenuItem asChild>
          <button type="button" data-lang={other} lang={other === 'en' ? 'en' : 'zh-Hant'}>
            <span className="av-ico" aria-hidden="true">
              🌐
            </span>
            {other === 'en' ? 'Language: English' : '語言：中文'}
          </button>
        </MenuItem>
        <MenuSeparator className="av-sep" />
        <Item className="av-out" testid="logout" onSelect={() => void logout(true)}>
          {t('登出')}
        </Item>
      </Menu>
      {personal && (
        <PersonalSettingsModal
          me={me}
          projects={projects.all}
          initialTab={personal === 'me' ? 'me' : undefined}
          onClose={() => setPersonal(null)}
          onAskAvatar={() => askAi.ask({ kind: 'my-avatar' })}
          onAskRole={project => askAi.ask({ kind: 'role', projects: [project] })}
        />
      )}
      {askAi.dialogs}
      {showWorkspaces && (
        <WorkspacesModal
          meId={me.participantId}
          onClose={() => setShowWorkspaces(false)}
          onOpenInvite={() => {
            setShowWorkspaces(false);
            setShowInvite(true);
          }}
          onOpenNewProject={reqOnly => {
            setShowWorkspaces(false);
            setNewProjReq(reqOnly);
          }}
        />
      )}
      {showInvite && (
        <AdminInviteModal
          onClose={() => setShowInvite(false)}
          onCreated={out => {
            setShowInvite(false);
            setInviteLink(out);
          }}
        />
      )}
      {inviteLink && <InviteLinkModal initial={inviteLink} onClose={() => setInviteLink(null)} />}
      {newProjReq !== null && (
        <NewProjectModal requestOnly={newProjReq} onClose={() => setNewProjReq(null)} />
      )}
    </>
  );
}
