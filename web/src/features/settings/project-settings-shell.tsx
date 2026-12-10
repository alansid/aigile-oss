import { useState, type MouseEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useParticipants, useProjects } from '../../shared/api/queries';
import type { Me } from '../../shared/api/types';
import { L } from '../../shared/i18n';
import { confirmDialog } from '../../shared/ui/confirm';
import { ProjectTimingReport } from '../card';
import { FlowAutomationPanel, useWorkflowConfig, WorkflowSettingsTab } from '../flow-settings';
import { SettingsApprovalRulesSection } from './components/approval-rules-section';
import { SettingsBasicsSection, type ProjectBasicsInfo } from './components/basics-section';
import { SettingsCardTemplatesSection } from './components/card-templates-section';
import { DangerZone, LockIcon } from './components/danger-zone';
import { SettingsKnowledgeSection } from './components/knowledge-section';
import { MemberRolesPanel } from './components/member-roles-panel';
import { SettingsMembershipSection } from './components/membership-section';
import { SettingsModelsSection } from './components/models-section';
import { SettingsRepositoriesSection, type ProjectRepoInfo } from './components/repositories-section';
import { useNavSummaries } from './use-nav-summaries';
import { isAdminOf } from '../../shared/permissions/members';

type ProjectItem = ProjectBasicsInfo & ProjectRepoInfo;

const GROUPS: [string, string, [string, string, string][]][] = [
  [
    '一般',
    'General',
    [
      ['basics', '基本資料', 'Basics'],
      ['repositories', '程式庫與分支', 'Repositories & branches'],
    ],
  ],
  [
    '人',
    'People',
    [
      ['membership', '成員名單', 'Membership'],
      ['roles', '成員與角色', 'Members & roles'],
    ],
  ],
  [
    '工作方式',
    'How we work',
    [
      ['workflow', '流程', 'Workflow'],
      ['approval-rules', '核准規則', 'Approval rules'],
      ['automation', '連線與腳本', 'Connections & scripts'],
      ['templates', '卡片範本', 'Card templates'],
      ['card-timing', '時間統計', 'Timing statistics'],
    ],
  ],
  [
    'AI',
    'AI',
    [
      ['models', '模型設定', 'Model settings'],
      ['knowledge', '知識庫整理 AI', 'Knowledge base AI'],
    ],
  ],
];

const ALL_SECTIONS: [string, string, string][] = [...GROUPS.flatMap(g => g[2]), ['review', '審查', 'Review']];

export function ProjectSettingsShell({
  projectId,
  section,
  me,
  onSelectSection,
  onOpenCard,
  onOpenRecovery,
  onGoAdminSkills,
}: {
  projectId: string;
  section: string;
  me: Me;
  onSelectSection: (section: string) => void;
  onOpenCard: (cardId: string) => void;
  onOpenRecovery?: (projectId: string) => void;
  onGoAdminSkills?: () => void;
}) {
  const projQ = useProjects();
  const [dirty, setDirty] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const navigate = useNavigate();
  const projData = projQ.data;
  const project = (projData?.items ?? []).find(p => p.id === projectId) as ProjectItem | undefined;
  const isAdmin = isAdminOf(projData, me.participantId);
  const isLead = (projData?.leaders?.[projectId] ?? []).includes(me.participantId);
  const ro = ((me as { readOnlyIn?: string[] }).readOnlyIn ?? []).includes(projectId);
  const editable = me.memberType === 'human' && !ro && (isAdmin || isLead);

  const automationOn = useWorkflowConfig(projectId).data?.flowV2 === true;
  const activeId = ALL_SECTIONS.some(([id]) => id === section) ? section : 'basics';
  const activeMeta = ALL_SECTIONS.find(([id]) => id === activeId) ?? ALL_SECTIONS[0]!;
  const projectName = project?.name ?? projectId;
  const displayName =
    projectId === '預設專案' && projectName === '預設專案' ? L(projectName, 'Default project') : projectName;
  const summaries = useNavSummaries(projectId, project);

  function renderSection() {
    if (!project) return <p className="muted">{L('找不到專案', 'Project not found')}</p>;
    if (activeId === 'basics') {
      return (
        <SettingsBasicsSection
          key={projectId}
          project={project}
          editable={editable}
          onOpenRecovery={onOpenRecovery}
          onDirtyChange={setDirty}
        />
      );
    }
    if (activeId === 'repositories') {
      return (
        <SettingsRepositoriesSection
          key={projectId}
          project={project}
          editable={editable}
          onDirtyChange={setDirty}
        />
      );
    }
    if (activeId === 'membership') {
      return (
        <SettingsMembershipSection
          key={projectId}
          projectId={projectId}
          editable={editable}
          onDirtyChange={setDirty}
        />
      );
    }
    if (activeId === 'roles') {
      return <MemberRolesPanel project={projectId} canEdit={editable} />;
    }
    if (activeId === 'workflow') {
      return <WorkflowSettingsTab project={projectId} projectName={displayName} canEdit={editable} />;
    }
    if (activeId === 'approval-rules') {
      return (
        <SettingsApprovalRulesSection projectId={projectId} projectName={displayName} editable={editable} />
      );
    }
    if (activeId === 'automation') {
      return <FlowAutomationPanel project={projectId} />;
    }
    if (activeId === 'templates') {
      return (
        <SettingsCardTemplatesSection
          key={projectId}
          projectId={projectId}
          editable={editable}
          onDirtyChange={setDirty}
        />
      );
    }
    if (activeId === 'card-timing') {
      return <ProjectTimingReport project={projectId} onOpenCard={onOpenCard} />;
    }
    if (activeId === 'models') {
      return <SettingsModelsSection projectId={projectId} projectName={displayName} editable={editable} />;
    }
    if (activeId === 'knowledge') {
      return (
        <SettingsKnowledgeSection projectId={projectId} editable={editable} onGoSkills={onGoAdminSkills} />
      );
    }
    return null;
  }

  const { pathname } = useLocation();
  const base = pathname.replace(/(\/settings)(\/.*)?$/, '$1');
  // 手機：/settings 只出分類清單，進到某一類才出內容（舊版 has-section）
  const hasSection = /\/settings\/[^/]+/.test(pathname);
  const header = L('專案設定', 'Project settings');
  const note = L(
    '管理員和專案負責人能改，其他成員只能看',
    'Admins and project leads can edit; other members can view',
  );

  const people = useParticipants().data ?? [];
  const leaders = (projData?.leaders?.[projectId] ?? [])
    .map(id => people.find(p => p.participantId === id)?.name)
    .filter(Boolean)
    .join(L('、', ', '));
  const readOnlyText = L(
    `只能看：要改請找專案負責人${leaders ? `（${leaders}）` : ''}或管理員`,
    `View only: ask the project lead${leaders ? ` (${leaders})` : ''} or an admin to change this`,
  );

  async function open(e: MouseEvent, go: () => void) {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    if (
      dirty &&
      !(await confirmDialog({
        title: L('放棄變更？', 'Discard changes?'),
        message: L(
          '你改的設定還沒儲存，離開後會不見。',
          'You have unsaved changes. They will be lost if you leave.',
        ),
        confirmText: L('放棄變更', 'Discard changes'),
      }))
    )
      return;
    go();
  }

  return (
    <article className={`project-settings${hasSection ? ' has-section' : ''}`} data-testid="project-settings">
      <header className="project-settings-header">
        <Link
          className="settings-mobile-back"
          to={base}
          onClick={e => void open(e, () => void navigate(base))}
        >
          ‹ {header}
        </Link>
        <h1>{header}</h1>
        <span>{displayName}</span>
        <small>{note}</small>
      </header>
      {hasSection && (
        <button
          type="button"
          className="settings-nav-toggle"
          aria-expanded={navOpen}
          data-settings-nav-toggle=""
          onClick={() => setNavOpen(o => !o)}
        >
          <span>{L(activeMeta[1], activeMeta[2])}</span>
          <span aria-hidden="true">{navOpen ? '▴' : '▾'}</span>
        </button>
      )}
      <nav className={`settings-nav${navOpen ? ' open' : ''}`} aria-label={header}>
        {GROUPS.map(([zh, en, items]) => (
          <section key={zh}>
            <h3>{L(zh, en)}</h3>
            <div>
              {items
                .filter(([id]) => id !== 'automation' || automationOn || (hasSection && activeId === id))
                .map(([id, sZh, sEn]) => (
                  <a
                    key={id}
                    href={`${base}/${id}`}
                    data-settings-section={id}
                    aria-current={hasSection && id === activeId ? 'page' : undefined}
                    onClick={e => {
                      setNavOpen(false);
                      if (hasSection && id === activeId) {
                        e.preventDefault();
                        return;
                      }
                      void open(e, () => onSelectSection(id));
                    }}
                  >
                    <span>{L(sZh, sEn)}</span>
                    {summaries[id] && <small data-settings-count={id}>{summaries[id]}</small>}
                  </a>
                ))}
            </div>
          </section>
        ))}
      </nav>
      <div className="settings-content">
        <h2>{L(activeMeta[1], activeMeta[2])}</h2>
        {editable && <p className="settings-note muted small">{note}</p>}
        {!editable && (
          <p className="settings-read-only">
            <LockIcon /> {readOnlyText}
          </p>
        )}
        <div className="settings-panel">{renderSection()}</div>
        {editable && activeId === 'basics' && project && (
          <DangerZone
            projectId={projectId}
            projectName={projectName}
            dirty={dirty}
            canClearChat={!!(project.visibility && project.canManage)}
          />
        )}
      </div>
    </article>
  );
}
