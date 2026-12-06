// 團隊頁（renderTeamPage）與團隊狀態／成員名單彈窗
import { useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useParticipants, useProjects } from '../../../shared/api/queries';
import type { Participant } from '../../../shared/api/types';
import { requestDm } from '../../../shared/dm-request';
import { L, t } from '../../../shared/i18n';
import { dupNameSet, isDupIn } from '../../../shared/team/dup-names';
import { Modal } from '../../../shared/ui/modal';
import { partitionTeamMembers, teamAlerts, teamRank } from '../logic';
import { useTeamStatus } from '../queries';
import type { TeamMemberStatus } from '../types';
import { rankLabel, TeamAlertRow, TeamRow } from './team-row';
import { SearchInput } from '../../../shared/ui/search-input';

const CHIP_RANKS = [2, 0, 1, 3];

/** 舊版 FOLD_ICO：收合箭頭，展開時由樣式轉向 */
const CHEVRON = (
  <svg className="ui-chev" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <path
      d="M6 3.5L10.5 8L6 12.5"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

/** 電腦版放在頂欄 #tb-page（那裡藏掉頁首），手機版放頁首 */
function TeamSearch({
  className,
  value,
  onChange,
}: {
  className: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <SearchInput
      className={`flt-q team-q ${className}`}
      data-testid="team-search"
      aria-label={L('找成員', 'Find a member')}
      placeholder={L('找名字、角色或代號', 'Find by name, role, or code')}
      value={value}
      onValue={onChange}
    />
  );
}

function TeamColumns() {
  return (
    <div className="team-columns">
      <b>{L('成員', 'Member')}</b>
      <b>{L('狀態', 'Status')}</b>
      <b>{L('在做什麼', 'Working on')}</b>
      <b>{L('最後出現', 'Last seen')}</b>
    </div>
  );
}

export function TeamPage({
  project,
  projectName,
  onOpenCard,
  onOpenMessage,
  todoLink,
  onOpenOwnedCards,
  onMention,
  inPage = true,
  meId,
}: {
  /** 有給才會在自己名下的 AI 那列放「私訊」 */
  meId?: string;
  project: string;
  projectName: string;
  onOpenCard?: (cardId: string) => void;
  onOpenMessage?: (messageId: string) => void;
  /** 摘要列右邊的「要你處理 N」（件數在 app 層算） */
  todoLink?: ReactNode;
  onOpenOwnedCards?: (participantId: string) => void;
  onMention?: (tag: string) => void;
  /** 在彈窗裡開時不借頂欄 */
  inPage?: boolean;
}) {
  const { data, isLoading, error } = useTeamStatus(project);
  const [query, setQuery] = useState('');
  const [rankFilter, setRankFilter] = useState<number | null>(null);
  const [showAllAlerts, setShowAllAlerts] = useState(false);
  const people = useParticipants().data as (Participant & { ownerParticipantId?: string })[] | undefined;
  const projectsData = useProjects().data;
  const dmOn = !!projectsData?.items?.find(x => x.id === project)?.dm?.on;
  const leadersOf = (pj: string) => projectsData?.leaders?.[pj] ?? [];
  const myAi = (id: string) =>
    dmOn && !!meId && !!people?.some(x => x.participantId === id && x.ownerParticipantId === meId);

  const { active, inactive } = useMemo(() => partitionTeamMembers(data?.members ?? []), [data?.members]);
  const dups = useMemo(() => dupNameSet([...active, ...inactive]), [active, inactive]);

  const topSlot = inPage ? document.getElementById('tb-page') : null;
  const filterMember = (m: TeamMemberStatus) => {
    const q = query.trim().toLowerCase();
    return !q || [m.name, m.role, m.shortCode].join(' ').toLowerCase().includes(q);
  };

  const filteredActive = active.filter(
    m => filterMember(m) && (rankFilter === null || teamRank(m) === rankFilter),
  );
  const filteredInactive = inactive.filter(filterMember);
  const alerts = teamAlerts(active, data?.unanswered ?? []);
  const shownAlerts = showAllAlerts ? alerts : alerts.slice(0, 3);

  if (isLoading) return <p className="muted">{t('載入中…')}</p>;
  if (error) return <p className="error">{(error as Error).message}</p>;

  const row = (m: TeamMemberStatus, isInactive: boolean) => {
    const person = people?.find(x => x.participantId === m.participantId);
    const canTiming =
      m.memberType === 'ai' && !!meId && (m.ownerParticipantId === meId || leadersOf(project).includes(meId));
    const timingProjects = (projectsData?.items ?? [])
      .filter(
        pj =>
          pj.id === project ||
          (person?.projects?.includes(pj.id) &&
            !!meId &&
            (m.ownerParticipantId === meId || leadersOf(pj.id).includes(meId))),
      )
      .map(pj => ({ id: pj.id, name: pj.name }));
    return (
      <TeamRow
        key={m.participantId}
        member={m}
        project={project}
        inactive={isInactive}
        meId={meId}
        isDup={isDupIn(m, dups)}
        canTiming={canTiming}
        timingProjects={timingProjects.length > 0 ? timingProjects : [{ id: project, name: projectName }]}
        onOpenCard={onOpenCard}
        onOpenMessage={onOpenMessage}
        onOpenOwnedCards={onOpenOwnedCards}
        onMention={onMention}
        onDm={
          m.memberType === 'ai' && myAi(m.participantId)
            ? () => requestDm({ aiId: m.participantId, project })
            : undefined
        }
      />
    );
  };

  return (
    <div className="project-page project-team" data-testid="team-page">
      <header className="work-title">
        <h2>{L('團隊', 'Team')}</h2>
        <span>
          {projectName} · {L('只列這個專案的人', 'Only people in this project')}
        </span>
        <TeamSearch className="m-team-q" value={query} onChange={setQuery} />
      </header>

      {topSlot &&
        createPortal(<TeamSearch className="tb-team-q" value={query} onChange={setQuery} />, topSlot)}

      <div className="project-summary">
        {CHIP_RANKS.map(r => {
          const count = active.filter(m => teamRank(m) === r).length;
          if (!count) return null;
          const pressed = rankFilter === r;
          return (
            <button
              key={r}
              type="button"
              className={`project-chip rank-${r} team-st`}
              data-team-rank={r}
              aria-pressed={pressed}
              onClick={() => setRankFilter(pressed ? null : r)}
            >
              {count} {rankLabel(r)}
            </button>
          );
        })}
        {todoLink}
      </div>

      <h3>
        {L('需要注意', 'Needs attention')}{' '}
        <small>{L('最近 7 天、這個專案', 'Last 7 days, this project')}</small>
      </h3>
      <div className="project-alerts">
        {alerts.length === 0 && (
          <div className="empty-box">
            <p>{L('最近 7 天沒有人卡住。', 'Nobody was stuck in the last 7 days.')}</p>
          </div>
        )}
        {shownAlerts.map(a => (
          <TeamAlertRow
            key={`${a.kind}-${a.member.participantId}`}
            alert={a}
            onOpenCard={onOpenCard}
            onOpenMessage={onOpenMessage}
          />
        ))}
        {alerts.length > 3 && (
          <button
            type="button"
            className="ui-fold-btn"
            aria-expanded={showAllAlerts}
            onClick={() => setShowAllAlerts(v => !v)}
          >
            {CHEVRON}
            <span>
              {showAllAlerts ? L('收起', 'Show less') : `${L('再看', 'Show more')} ${alerts.length - 3}`}
            </span>
          </button>
        )}
      </div>

      <h3>
        {L('在用的成員', 'Active members')} <span className="wcount">({filteredActive.length})</span>
      </h3>
      <TeamColumns />
      {filteredActive.map(m => row(m, false))}

      <details className="ui-fold inactive-members" hidden={rankFilter !== null}>
        <summary>
          {CHEVRON}
          <h3>
            {L('沒在用的成員', 'Inactive members')}{' '}
            <span className="wcount">({filteredInactive.length})</span>
          </h3>
        </summary>
        {filteredInactive.length > 0 && <TeamColumns />}
        {filteredInactive.map(m => row(m, true))}
      </details>

      <details className="ui-fold">
        <summary>
          {CHEVRON}
          {L('狀態怎麼判斷？', 'How is status decided?')}
        </summary>
        {L(
          '優先看負責的卡，再看最新訊息。AI 超過 20 分鐘沒出現算可能斷線，開著等待腳本放寬到 60 分鐘。',
          'Cards take priority over tagged messages. An AI may be offline after 20 minutes, or 60 minutes with a watcher.',
        )}
      </details>
    </div>
  );
}

export function TeamStatusModal({
  project,
  projectName,
  onClose,
  onOpenCard,
}: {
  project: string;
  projectName: string;
  onClose: () => void;
  onOpenCard?: (cardId: string) => void;
}) {
  return (
    <Modal
      title={`${L('團隊狀態', 'Team status')} · ${projectName}`}
      size="wide"
      onClose={onClose}
      foot={
        <button type="button" className="btn" onClick={onClose}>
          {t('關閉')}
        </button>
      }
    >
      <TeamPage project={project} projectName={projectName} onOpenCard={onOpenCard} inPage={false} />
    </Modal>
  );
}
