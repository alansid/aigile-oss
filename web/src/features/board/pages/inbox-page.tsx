// 要你處理：待審建案、流程等你、各類待辦、給你知道的
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSuggestions } from '../../../shared/cards';
import { L, t } from '../../../shared/i18n';
import type { Me } from '../../../shared/api/types';
import {
  askNotices,
  decidingMe,
  inView,
  todoContext,
  useAnswered,
  useFlowTodo,
  useInboxFocus,
  useTodo,
  verifyingMe,
} from '../../../shared/todo';
import { AskSection } from '../components/inbox/ask-section';
import { ConfirmSection } from '../components/inbox/confirm-section';
import { DecisionSection } from '../components/inbox/decision-section';
import { DmSection } from '../components/inbox/dm-section';
import { FlowQaModal } from '../components/inbox/flow-qa-modal';
import { FlowSection } from '../components/inbox/flow-section';
import { LeadSection } from '../components/inbox/lead-section';
import { NotesSection } from '../components/inbox/notes-section';
import { ReviewSection } from '../components/inbox/review-section';
import { SuggestionSection } from '../components/inbox/suggestion-section';
import { VerifySection } from '../components/inbox/verify-section';
import { PendingRequests } from '../components/pending-requests';
import { noteList } from '../inbox-logic';
import { useInboxWrites } from '../inbox-queries';
import type { InboxActions } from '../inbox-types';

export function InboxPage({ me, view, actions }: Props) {
  const todo = useTodo(me);
  const flow = useFlowTodo(true);
  const suggestions = useSuggestions().data;
  const answered = useAnswered();
  const writes = useInboxWrites();
  const [qa, setQa] = useState('');
  const focus = useInboxFocus();
  const meId = me.participantId;

  const lists = useMemo(() => {
    const ctx = todoContext(todo.input);
    const cards = todo.input.cards.filter(c => inView(c.project, view));
    const isHuman = me.memberType !== 'ai';
    const inProject = (project: string | null | undefined) => view === 'hub' || !project || project === view;
    return {
      decisions: cards.filter(c => decidingMe(c, meId)),
      verify: cards.filter(c => verifyingMe(c, meId, isHuman)),
      flowApprovals: cards.filter(
        c =>
          c.status !== '已封存' &&
          c.flow?.kind === 'approve' &&
          !!c.flow.waits?.some(w => w.participantId === meId),
      ),
      confirms: todo.confirms.filter(d => inView(d.project, view) && !answered.has(d.messageId)),
      asks: askNotices(todo.input.notices, ctx).filter(n => inProject(n.project)),
      dms: todo.input.notices.filter(n => n.dm && inProject(n.project)),
      notes: noteList(todo.input, view),
    };
  }, [todo.input, todo.confirms, view, answered, meId, me.memberType]);
  const sugg = (suggestions ?? []).filter(g => inView(g.project, view));

  // 從首頁點某一件過來：捲到那一件
  useEffect(() => {
    if (!focus?.key || !todo.ready || Date.now() > focus.until) return;
    const id = focus.key.slice(2);
    const selector = {
      c: `[data-dcard="${id}"]`,
      m: `[data-conf-row="${id}"]`,
      s: `[data-sugg-row="${id}"]`,
      v: `[data-ver-row="${id}"]`,
      n: `#fyi-${CSS.escape(id)}`,
      j: `[data-join-row="${id}"]`,
      r: `[data-rv-row="${id}"]`,
      k: `[data-skrev-row="${id}"]`,
      f: `[data-flow-item="${CSS.escape(focus.key)}"]`,
    }[focus.key[0]!];
    const el = selector ? document.querySelector(selector) : null;
    if (!el) return;
    el.scrollIntoView({ block: 'center' });
    el.classList.add('flash');
  }, [focus, todo.ready]);

  const count = todo.counts[view] || 0;
  const joins = (todo.notes?.joins ?? []).filter(
    j => inView(j.project, view) && todo.input.dueForMe(j.project, j.createdAt),
  );
  const skills = (todo.notes?.skillReviews ?? []).filter(
    k => inView(k.project, view) && todo.input.dueForMe(k.project, k.uploadedAt),
  );
  const reviews = (todo.notes?.reviews ?? []).filter(r => inView(r.project, view));
  const { decisions, verify, flowApprovals, confirms, asks, dms, notes } = lists;
  const countText = count ? L(`${count} 件`, `${count} items`) : L('目前沒有', 'Nothing right now');
  const topPage = document.getElementById('tb-page');
  const empty =
    !decisions.length &&
    !verify.length &&
    !confirms.length &&
    !asks.length &&
    !dms.length &&
    !joins.length &&
    !skills.length &&
    !reviews.length &&
    !sugg.length;
  const hasFlow =
    flowApprovals.length > 0 ||
    [flow.qa, flow.late, flow.delegated, flow.collections].some(list =>
      list.some(x => inView(x.project, view)),
    );
  const verifySection = (
    <VerifySection cards={verify} todo={todo} view={view} writes={writes} actions={actions} />
  );

  return (
    <div id="page-work" data-testid="inbox-page">
      <div className="work-head">
        <div className="work-title">
          <h2>{t('要你處理')}</h2>
          <span className="muted small">{countText}</span>
        </div>
      </div>
      {topPage &&
        createPortal(
          <span className="tb-sub" data-tb-inbox-count title={countText}>
            {countText}
          </span>,
          topPage,
        )}
      {focus?.acceptOnly ? (
        verifySection
      ) : (
        <>
          <PendingRequests requests={todo.requests} onReview={actions.projectRequests} />
          <FlowSection
            flow={flow}
            approvals={flowApprovals}
            view={view}
            openCard={actions.openCard}
            openQa={setQa}
          />
          {todo.ready && empty && !hasFlow && (
            <section className="wpanel">
              <p className="muted">{t('目前沒有要你處理的事。')}</p>
            </section>
          )}
          <LeadSection
            joins={joins}
            skills={skills}
            meId={meId}
            todo={todo}
            writes={writes}
            actions={actions}
          />
          <DmSection items={dms} writes={writes} actions={actions} />
          <ReviewSection items={reviews} writes={writes} actions={actions} />
          <AskSection items={asks} todo={todo} writes={writes} actions={actions} />
          <DecisionSection cards={decisions} meId={meId} writes={writes} actions={actions} />
          {verifySection}
          <ConfirmSection
            items={confirms}
            texts={todo.input.texts}
            me={me}
            writes={writes}
            actions={actions}
          />
          <SuggestionSection items={sugg} meId={meId} writes={writes} actions={actions} />
          <NotesSection
            list={notes}
            account={todo.notes?.account ?? []}
            more={todo.notes?.more ?? 0}
            todo={todo}
            writes={writes}
            actions={actions}
            openQa={setQa}
          />
        </>
      )}
      {qa && <FlowQaModal id={qa} onClose={() => setQa('')} />}
    </div>
  );
}
interface Props {
  me: Me;
  view: string;
  actions: InboxActions;
}
