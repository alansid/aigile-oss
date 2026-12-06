// 專案首頁（舊版 projectOverview）：最近 7 天的數字、每天完成幾張、團隊、最近完成
import { useState } from 'react';
import { L, lang } from '../../../shared/i18n';
import { TeamPanel, type TeamPanelActions } from '../components/overview/team-panel';
import { agoText } from '../format';
import { overviewDays, teamSummary } from '../overview-logic';
import { useCardStats, useOverviewTeam, type CardStats } from '../overview-queries';

interface Props {
  project: string;
  projectName: string;
  actions: TeamPanelActions;
}

export function OverviewPage({ project, projectName, actions }: Props) {
  const [days] = useState(() => overviewDays());
  const stats = useCardStats(project, days);
  const team = useOverviewTeam(project);
  const error = stats.error ?? team.error;
  if (error) return <>{error.message}</>;
  if (!stats.data || !team.data) return <p role="status">…</p>;
  const summary = teamSummary(team.data.members, team.data.unanswered ?? []);
  return (
    <section className="project-page">
      <h2 className="ov-desk-hide">
        {projectName} · {L('專案首頁', 'Project home')}
      </h2>
      <p>
        {L('最近 7 天', 'Last 7 days')} · {rangeText(days)}
      </p>
      <Counts stats={stats.data} />
      <div className="overview-columns">
        <Chart days={days} values={stats.data.perDay} />
        <TeamPanel totals={summary.totals} alert={summary.alerts[0]} actions={actions} />
      </div>
      <RecentDone cards={stats.data.recentDone} openCard={actions.openCard} />
    </section>
  );
}

function rangeText(days: Date[]) {
  const from = days[0]!;
  const to = days[days.length - 1]!;
  if (lang() === 'en') return `${from.toLocaleDateString('en-US')} – ${to.toLocaleDateString('en-US')}`;
  const full = (d: Date) => `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
  const short = `${to.getMonth() + 1}/${to.getDate()}`;
  return `${full(from)} – ${to.getFullYear() !== from.getFullYear() ? full(to) : short}`;
}

function Counts({ stats }: { stats: CardStats }) {
  const u = stats.review.unverified;
  const oldest = u.oldest ? L('，最早', ', oldest') + ' ' + agoText(u.oldest) : '';
  const items: [string, number, string][] = [
    [L('新增的卡片', 'Cards created'), stats.created, ''],
    [L('完成的卡片', 'Cards done'), stats.done, ''],
    [
      L('等確認', 'In review'),
      stats.review.count,
      u.count ? L(`其中 ${u.count} 張做完還沒驗收`, `${u.count} of them done, not verified`) + oldest : '',
    ],
    [L('卡住', 'Blocked'), stats.stuck.count, stats.stuck.items.map(c => c.cardId).join(' · ')],
  ];
  return (
    <div className="overview-stats">
      {items.map(([label, n, note]) => (
        <div key={label}>
          {label}
          <strong>{n}</strong>
          <small>{note}</small>
        </div>
      ))}
    </div>
  );
}

function Chart({ days, values }: { days: Date[]; values: number[] }) {
  const max = Math.max(1, ...values);
  return (
    <section className="hub-panel">
      <h3>{L('每天完成幾張', 'Cards done per day')}</h3>
      <div className="overview-chart">
        {days.map((d, i) => {
          const n = values[i] ?? 0;
          return (
            <div key={d.toISOString()}>
              <b>{n || ' '}</b>
              <i className={n ? '' : 'zero'} style={{ height: Math.max(2, (72 * n) / max) }} />
              <small>
                {d.getMonth() + 1}/{d.getDate()}
              </small>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function RecentDone({ cards, openCard }: { cards: CardStats['recentDone']; openCard: (id: string) => void }) {
  return (
    <section className="hub-panel">
      <h3>{L('最近完成', 'Recently done')}</h3>
      {cards.map(c => (
        <p key={c.cardId}>
          <button
            type="button"
            className="link"
            data-project-card={c.cardId}
            onClick={() => openCard(c.cardId)}
          >
            {c.cardId} {c.title}
          </button>{' '}
          · {c.done?.by?.name || ''} · {agoText(c.done?.at)}
        </p>
      ))}
      {!cards.length && L('最近 7 天沒有完成的卡。', 'No cards completed in the last 7 days.')}
    </section>
  );
}
