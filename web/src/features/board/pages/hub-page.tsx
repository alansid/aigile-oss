// 首頁（舊版 hubHtml）：問候、新手上路、三個數字、專案／要你處理／我負責的卡
import { useParticipants, useProjects } from '../../../shared/api/queries';
import type { Me } from '../../../shared/api/types';
import { L, lang, t, personName } from '../../../shared/i18n';
import { setHubView, useHubView, useTodo, type Todo } from '../../../shared/todo';
import { ProjectIcon } from '../../../shared/ui/project-icon';
import { HubMyCards } from '../components/hub-mine';
import { HubNeeds } from '../components/hub-needs';
import { HubNotices } from '../components/hub-notices';
import { HubProjects } from '../components/hub-projects';
import { PendingRequests } from '../components/pending-requests';
import { greeting } from '../hub-logic';
import type { BoardActions } from '../types';
import { isAdminOf } from '../../../shared/permissions/members';

export function HubPage({ me, actions }: { me: Me; actions: BoardActions }) {
  const todo = useTodo(me);
  const view = useHubView();
  const people = useParticipants().data ?? [];
  const projectsData = useProjects().data;
  if (!todo.cards.data?.loaded || !todo.input.team) return <p className="muted">{t('載入中…')}</p>;
  const mine = todo.input.cards.filter(c => c.owner?.participantId === me.participantId);
  const now = new Date();
  const date =
    lang() === 'en'
      ? now.toLocaleDateString('en-US')
      : `${now.getFullYear()}/${now.getMonth() + 1}/${now.getDate()}`;
  return (
    <div className="project-page hub-v2">
      <header className="work-title">
        <h2>
          {t(greeting(now.getHours()))}
          {L('，', ', ')}
          <span>{personName(me.name)}</span>
        </h2>
        <small>{date}</small>
      </header>
      <HubNotices
        me={me}
        todo={todo}
        people={people}
        isAdmin={isAdminOf(projectsData, me.participantId)}
        actions={actions}
      />
      <Metrics todo={todo} mine={mine} />
      <div className={view.tab === 'projects' ? '' : 'hub-columns'}>
        <section className={view.tab === 'needs' ? 'hub-panel hub-needs' : 'hub-panel'}>
          {view.tab === 'projects' && <HubProjects me={me} todo={todo} actions={actions} />}
          {view.tab === 'needs' && (
            <>
              <PendingRequests requests={todo.requests} onReview={actions.projectRequests} />
              <HubNeeds todo={todo} actions={actions} />
            </>
          )}
          {view.tab === 'mine' && <HubMyCards mine={mine} todo={todo} actions={actions} />}
        </section>
        {view.tab !== 'projects' && <Aside todo={todo} actions={actions} />}
      </div>
    </div>
  );
}

const summary = (pairs: [number, string][]) =>
  pairs
    .filter(([n]) => n)
    .map(([n, label]) => `${n} ${label}`)
    .join(' · ');

function Metrics({ todo, mine }: { todo: Todo; mine: Todo['input']['cards'] }) {
  const { tab } = useHubView();
  const { items, counts, projects, requests } = todo;
  const kinds = (list: string[]) => items.filter(x => list.includes(x.kind)).length;
  const decide = kinds(['決策', '需確認']);
  const reply = kinds(['回覆']);
  const verify = kinds(['驗收']);
  const needs = summary([
    [decide, L('要你決定', 'decide')],
    [reply, L('要你回覆', 'reply')],
    [verify, L('等你驗收', 'verify')],
    [items.length - decide - reply - verify, L('其他', 'other')],
  ]);
  const list = projects.all.filter(p => projects.mine.includes(p.id));
  const needsDetail = requests.total
    ? L('待審建案申請', 'Pending project requests')
    : items.length
      ? needs
      : L('都處理完了', 'All clear');
  const metrics = [
    {
      value: 'projects' as const,
      n: list.length,
      label: L('專案', 'Projects'),
      detail: `${list.filter(p => p.starred).length} ${L('個加星號', 'starred')}`,
    },
    { value: 'needs' as const, n: counts.hub ?? 0, label: L('要你處理', 'Needs you'), detail: needsDetail },
    {
      value: 'mine' as const,
      n: mine.length,
      label: L('我負責的卡', 'My cards'),
      detail: summary([
        [mine.filter(c => c.status === '受阻').length, L('卡住', 'blocked')],
        [mine.filter(c => c.status === '進行中').length, L('進行中', 'in progress')],
      ]),
    },
  ];
  return (
    <nav className="hub-metrics">
      {metrics.map(m => (
        <button
          key={m.value}
          type="button"
          data-hub-choice="tab"
          data-value={m.value}
          aria-pressed={m.value === tab}
          onClick={() => setHubView({ tab: m.value })}
        >
          <strong className={m.value === 'needs' && m.n ? 'needs-count' : ''}>{m.n}</strong>
          <b>{m.label}</b>
          <small>{m.detail}</small>
        </button>
      ))}
    </nav>
  );
}

function Aside({ todo, actions }: { todo: Todo; actions: BoardActions }) {
  const { projects, counts } = todo;
  const list = projects.all
    .filter(p => projects.mine.includes(p.id))
    .sort((a, b) => Number(!!b.starred) - Number(!!a.starred) || a.name.localeCompare(b.name));
  return (
    <aside className="hub-panel hub-side">
      <header>
        <b>{L('我的專案', 'My projects')}</b>
        <button type="button" className="link" onClick={() => setHubView({ tab: 'projects' })}>
          {L('全部', 'All')} ›
        </button>
      </header>
      {list.map(p => (
        <button
          key={p.id}
          type="button"
          className="hub-side-row"
          data-proj={p.id}
          onClick={() => actions.goView(p.id)}
        >
          <ProjectIcon id={p.id} projects={projects} size={24} />
          <span>
            {p.starred ? '★ ' : ''}
            {projects.name(p.id)}
          </span>
          {!!counts[p.id] && <b className="hub-pill">{counts[p.id]}</b>}
        </button>
      ))}
    </aside>
  );
}
