// 專案首頁的團隊小卡：各狀態人數、看團隊、第一則需要注意的事
import { L } from '../../../../shared/i18n';
import { agoText } from '../../format';
import type { OverviewMember, TeamAlert } from '../../overview-logic';

export interface TeamPanelActions {
  openCard: (cardId: string) => void;
  goTeam: () => void;
  goMessages: () => void;
}

const rankLabel = (rank: number) =>
  [
    L('卡住', 'Stuck'),
    L('等人決定', 'Awaiting decision'),
    L('在做', 'Working'),
    L('可能斷線', 'May be offline'),
  ][rank];

function WorkLink({ member, actions }: { member: OverviewMember; actions: TeamPanelActions }) {
  const s = member.status;
  if (s?.cardId) {
    const id = s.cardId;
    return (
      <button type="button" className="link" data-project-card={id} onClick={() => actions.openCard(id)}>
        {id} {s.title}
      </button>
    );
  }
  if (s?.messageId) {
    return (
      <button type="button" className="link" data-team-message={s.messageId} onClick={actions.goMessages}>
        {s.title}
      </button>
    );
  }
  return member.memberType === 'ai' ? <>{L('沒有在做的卡', 'No active card')}</> : null;
}

function Alert({ alert, actions }: { alert: TeamAlert; actions: TeamPanelActions }) {
  const m = alert.member;
  if (alert.kind === 'blocked') {
    return (
      <div className="team-alert blocked">
        <span>
          {m.name} · {rankLabel(0)}
        </span>{' '}
        <WorkLink member={m} actions={actions} />
      </div>
    );
  }
  if (alert.kind === 'unread') {
    const who = m.memberType === 'ai' ? '它' : '這位成員'; // i18n-ok：下面自己分中英
    const n = alert.count;
    return (
      <div className="team-alert">
        <span>
          {m.name}{' '}
          {L(
            `有 ${n} 則 @ ${who}的訊息還沒看，最早一則`,
            `has ${n} unread mention${n === 1 ? '' : 's'}, oldest`,
          )}{' '}
          {agoText(alert.since)}
        </span>{' '}
        <button
          type="button"
          className="btn small"
          data-team-message={alert.messageId}
          onClick={actions.goMessages}
        >
          {L('看訊息', 'View messages')}
        </button>
      </div>
    );
  }
  const owner = (m as OverviewMember & { ownerName?: string }).ownerName;
  return (
    <div className="team-alert">
      <span>
        {m.name} · {rankLabel(3)} · {agoText(m.lastSeenAt)}
      </span>{' '}
      {owner && (
        <button type="button" className="link" data-team-mention={owner} onClick={actions.goMessages}>
          {L('@ 所屬的人', 'Mention owner')}
        </button>
      )}
    </div>
  );
}

interface Props {
  totals: { rank: number; count: number }[];
  alert: TeamAlert | undefined;
  actions: TeamPanelActions;
}

export function TeamPanel({ totals, alert, actions }: Props) {
  return (
    <section className="hub-panel">
      <div className="hub-panel-head">
        <h3>{L('團隊', 'Team')}</h3>
        <button type="button" data-nav="team" className="link" onClick={actions.goTeam}>
          {L('看團隊', 'Open team')} ›
        </button>
      </div>
      <div className="project-summary">
        {totals.map(({ rank, count }) => (
          <button
            key={rank}
            type="button"
            className={`project-chip rank-${rank} team-st`}
            data-team-rank={rank}
            aria-pressed="false"
            title={L('只看這個狀態，再按一次取消', 'Show only this status; click again to clear')}
          >
            {count} {rankLabel(rank)}
          </button>
        ))}
      </div>
      {alert ? (
        <Alert alert={alert} actions={actions} />
      ) : (
        <div className="empty-box">
          <p>{L('最近 7 天沒有人卡住。', 'Nobody was stuck in the last 7 days.')}</p>
        </div>
      )}
    </section>
  );
}
