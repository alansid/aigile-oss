// 要你處理：依需要回答、驗收、同意分組。
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Card } from '../../../shared/cards';
import { L, t } from '../../../shared/i18n';
import type { Me } from '../../../shared/api/types';
import { Modal } from '../../../shared/ui/modal';
import {
  askNotices,
  decidingMe,
  inView,
  todoContext,
  useAnswered,
  useInboxFocus,
  useTodo,
  verifyingMe,
  type CodeReviewAsk,
} from '../../../shared/todo';
import { suggestionTitle } from '../../../shared/todo/logic';
import { AskSection } from '../components/inbox/ask-section';
import {
  AttentionRow,
  ClosedAttentionRow,
  useClosedAttention,
  type AttentionRowModel,
} from '../components/inbox/attention-row';
import { AttentionMessageActions } from '../components/inbox/attention-message-actions';
import { ConfirmSection } from '../components/inbox/confirm-section';
import { DecisionSection, DecisionShortActions } from '../components/inbox/decision-section';
import { DmSection } from '../components/inbox/dm-section';
import { FlowQaModal } from '../components/inbox/flow-qa-modal';
import { FlowSection } from '../components/inbox/flow-section';
import { LeadSection } from '../components/inbox/lead-section';
import { NotesSection } from '../components/inbox/notes-section';
import { approveReviewedCommit, ReviewSection } from '../components/inbox/review-section';
import { SuggestionSection } from '../components/inbox/suggestion-section';
import { VerifySection } from '../components/inbox/verify-section';
import { VerifyEvidence } from '../components/inbox/verify-evidence';
import { Section } from '../components/inbox/section';
import { noteList } from '../inbox-logic';
import { toast } from '../../../shared/ui/toast';
import { useInboxWrites, useResponseItems } from '../inbox-queries';
import type { InboxActions } from '../inbox-types';
import './inbox-page.css';

type Category = 'answer' | 'verify' | 'approve';
const categories: readonly Category[] = ['answer', 'verify', 'approve'];
const emptyFlow = { qa: [], late: [], delegated: [] };
const stepGroup = (step: Card['flow']): Category | undefined => {
  if (step?.act === 'review' || step?.kind === 'tick' || step?.kind === 'aiJudging') return 'verify';
  if (step?.kind === 'choose' || step?.act === 'answer') return 'answer';
  if (step?.kind === 'approve') return 'approve';
};

export function InboxPage({ me, view, actions }: Props) {
  const todo = useTodo(me, true);
  const { flow, suggestions } = todo.input;
  const responses = useResponseItems();
  const answered = useAnswered();
  const writes = useInboxWrites();
  const [qa, setQa] = useState('');
  const [category, setCategory] = useState<Category | 'all'>('all');
  const [project, setProject] = useState('');
  const [newest, setNewest] = useState(false);
  const [batch, setBatch] = useState(false);
  const [showNotices, setShowNotices] = useState(false);
  const [reviewFollowups, setReviewFollowups] = useState<CodeReviewAsk[]>([]);
  const focus = useInboxFocus();
  const meId = me.participantId;
  const scope = view === 'hub' && project ? project : view;

  const lists = useMemo(() => {
    const ctx = todoContext(todo.input);
    const cards = todo.input.cards.filter(c => inView(c.project, scope));
    const isHuman = me.memberType !== 'ai';
    const inProject = (project: string | null | undefined) => inView(project, scope);
    return {
      decisions: cards.filter(c => decidingMe(c, meId)),
      verify: cards.filter(c => verifyingMe(c, meId, isHuman)),
      flowCards: cards.filter(
        c =>
          c.status !== '已封存' &&
          !!stepGroup(c.flow) &&
          !!c.flow?.waits?.some(w => w.participantId === meId),
      ),
      confirms: todo.confirms.filter(d => inProject(d.project) && !answered.has(d.messageId)),
      asks: askNotices(todo.input.notices, ctx).filter(n => inProject(n.project)),
    };
  }, [todo.input, todo.confirms, scope, answered, meId, me.memberType]);
  const sugg = suggestions.filter(g => inView(g.project, scope));

  // 從首頁點某一件過來：讓鍵盤從指定待辦接續。
  useEffect(() => {
    if (!focus?.key || Date.now() > focus.until) return;
    const id = CSS.escape(focus.key.slice(2));
    const selector = {
      c: `[data-dcard="${id}"]`,
      m: `[data-conf-row="${id}"]`,
      s: `[data-sugg-row="${id}"]`,
      v: `[data-ver-row="${id}"]`,
      n: `#fyi-${id}`,
      j: `[data-join-row="${id}"]`,
      r: `[data-rv-row="${id}"]`,
      k: `[data-skrev-row="${id}"]`,
      f: `[data-flow-item="${CSS.escape(focus.key)}"]`,
    }[focus.key[0]!];
    const root = document.getElementById('page-work');
    if (!root) return;
    const attentionSelector = `[data-attention-focus="${CSS.escape(focus.key)}"]`;
    const focusRow = () => {
      const el =
        root.querySelector<HTMLElement>(attentionSelector) ??
        (selector ? root.querySelector<HTMLElement>(selector) : null);
      if (!el) return;
      if (!el.hasAttribute('tabindex')) el.tabIndex = -1;
      el.focus({ preventScroll: true });
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return () => {};
      el.classList.add('flash');
      const timer = window.setTimeout(() => el.classList.remove('flash'), 1200);
      return () => {
        window.clearTimeout(timer);
        el.classList.remove('flash');
      };
    };
    let clearFlash = focusRow();
    if (clearFlash) return clearFlash;
    const observer = new MutationObserver(() => {
      clearFlash = focusRow();
      if (clearFlash) observer.disconnect();
    });
    observer.observe(root, { childList: true, subtree: true });
    const expiry = window.setTimeout(() => observer.disconnect(), Math.max(0, focus.until - Date.now()));
    return () => {
      window.clearTimeout(expiry);
      observer.disconnect();
      clearFlash?.();
    };
  }, [focus]);

  const joins = (todo.notes?.joins ?? []).filter(
    j => inView(j.project, scope) && todo.input.dueForMe(j.project, j.createdAt),
  );
  const skills = (todo.notes?.skillReviews ?? []).filter(
    k => inView(k.project, scope) && todo.input.dueForMe(k.project, k.uploadedAt),
  );
  const reviews = (todo.notes?.reviews ?? []).filter(r => inView(r.project, scope));
  const showProjectRequests = scope === view;
  const sourceItems = new Map(responses.data?.items.map(item => [item.id, item]));
  const { confirms, decisions, verify, asks } = lists;
  const messageCategory = (d: (typeof confirms)[number]) =>
    sourceItems.get(`message:${d.messageId}`)?.category || d.category;
  const answerConfirms = confirms.filter(d => messageCategory(d) !== 'approve');
  const approvalConfirms = confirms.filter(d => messageCategory(d) === 'approve');
  const flowIds = new Set(flow.qa.map(x => `${x.cardId}:${x.stepId || ''}`));
  const flowCards = lists.flowCards.filter(c => {
    if (c.flow?.act === 'review' && reviews.some(review => review.cardId === c.cardId)) return false;
    return (
      !['answer', 'confirm'].includes(c.flow?.act || '') ||
      !flowIds.has(`${c.cardId}:${c.flow?.stepId || ''}`)
    );
  });
  const flowProps = { view: scope, openCard: actions.openCard, openQa: setQa, meId };
  const confirmProps = { texts: todo.input.texts, me, writes, actions };
  const leadProps = { meId, todo, writes, actions };
  const verifyProps = { todo, view: scope, writes, actions };
  const retainReviewCommit = (item: CodeReviewAsk) =>
    setReviewFollowups(old => [...old.filter(other => other.cardId !== item.cardId), item]);
  const rows: AttentionRowModel[] = [];
  const add = (row: AttentionRowModel, cardId?: string, stepId?: string) => {
    const canonical = sourceItems.get(row.id);
    const card = canonical?.source.cardIds[0] || cardId;
    rows.push({
      ...row,
      group: canonical?.category || row.group,
      at: canonical?.createdAt || row.at,
      title: canonical?.question || row.title,
      source: card ? `${card} · ${row.source}` : row.source,
      openSource: card ? () => actions.openCard(card, stepId || canonical?.source.stepId) : row.openSource,
    });
  };
  const detailButton = (openDetail: () => void) => (
    <button type="button" className="btn small" onClick={openDetail}>
      {L('看內容', 'View details')}
    </button>
  );
  for (const item of confirms) {
    const approve = messageCategory(item) === 'approve';
    add(
      {
        id: `message:${item.messageId}`,
        group: approve ? 'approve' : 'answer',
        at: item.createdAt,
        title: item.title || t('（無標題）'),
        source: L('訊息', 'Message') + (item.author?.name ? ` · ${item.author.name}` : ''),
        focusKey: `m:${item.messageId}`,
        openSource: () => actions.goMessages(item.project, item.messageId),
        actions: openDetail => (
          <AttentionMessageActions
            messageId={item.messageId}
            meId={meId}
            approve={approve}
            text={todo.input.texts.get(item.messageId)}
            writes={writes}
            openDetail={openDetail}
          />
        ),
        content: <ConfirmSection items={[item]} {...confirmProps} />,
      },
      item.cardIds?.[0],
    );
  }
  for (const item of asks) {
    const id = `message:${item.messageId}`;
    add(
      {
        id,
        group: 'answer',
        at: item.createdAt,
        title:
          item.preview
            ?.trimStart()
            .split('\n', 1)[0]
            ?.replace(/^\[[^\]]+\]\s*/, '') || t('（無標題）'),
        source: `${L('訊息', 'Message')} · ${item.sender.name}`,
        focusKey: `n:${item.notificationId}`,
        openSource: () => actions.goMessages(item.project, item.messageId),
        actions: openDetail =>
          item.flowAction || item.sender.cloud ? (
            detailButton(openDetail)
          ) : (
            <button type="button" className="btn small" onClick={openDetail}>
              {L('寫回覆', 'Write a reply')}
            </button>
          ),
        content: <AskSection items={[item]} me={me} {...leadProps} />,
      },
      item.cardIds?.[0],
    );
  }
  for (const card of decisions)
    add(
      {
        id: `decision:${card.cardId}`,
        group: 'answer',
        at: card.updatedAt,
        title: card.decision?.question || card.title,
        source: L('決策卡', 'Decision card'),
        focusKey: `c:${card.cardId}`,
        actions: openDetail => (
          <DecisionShortActions
            card={card}
            meId={meId}
            writes={writes}
            openDetail={openDetail}
            onHandled={() => markHandled(`decision:${card.cardId}`)}
          />
        ),
        content: <DecisionSection cards={[card]} meId={meId} writes={writes} actions={actions} />,
      },
      card.cardId,
    );
  for (const card of verify)
    add(
      {
        id: `verification:${card.cardId}`,
        group: 'verify',
        at: card.updatedAt,
        title: card.title,
        source: L('驗收', 'Verification'),
        focusKey: `v:${card.cardId}`,
        actions: () => (
          <>
            <VerifyEvidence card={card} openCard={actions.openCard} />
            <div className="attention-direct">
              <VerifySection
                cards={[card]}
                {...verifyProps}
                compact
                onHandled={() => markHandled(`verification:${card.cardId}`)}
              />
            </div>
          </>
        ),
        content: (
          <div className="attention-context">
            <p>{card.next || card.title}</p>
            {card.report ? (
              <button
                type="button"
                className="btn small"
                data-ver-report={card.report.messageId}
                onClick={() => actions.goMessages(card.project, card.report?.messageId)}
              >
                {L('看回報', 'View report')}
              </button>
            ) : (
              <span className="muted small ver-noreport">{t('AI 還沒交回報')}</span>
            )}
          </div>
        ),
      },
      card.cardId,
    );
  for (const card of flowCards) {
    const flow = card.flow!;
    add(
      {
        id: `step:${card.cardId}/${flow.stepId}/${flow.kind}`,
        group: stepGroup(flow)!,
        at: card.updatedAt,
        title: flow.item || card.title,
        source:
          flow.kind === 'choose'
            ? L('流程決策點', 'Workflow decision')
            : flow.stepName || L('流程步驟', 'Workflow step'),
        focusKey: `f:fa:${card.cardId}:${flow.stepId || ''}`,
        actions: () => (
          <>
            {stepGroup(flow) === 'verify' && <VerifyEvidence card={card} openCard={actions.openCard} />}
            <div className="attention-direct">
              <FlowSection flow={emptyFlow} cards={[card]} {...flowProps} />
            </div>
          </>
        ),
        content: (
          <div className="attention-context">
            <p>
              {card.title}
              {flow.stepName ? ` · ${flow.stepName}` : ''}
            </p>
            {flow.reason && <p>{flow.reason}</p>}
          </div>
        ),
      },
      card.cardId,
      flow.stepId,
    );
  }
  for (const type of ['qa', 'late', 'delegated'] as const) {
    for (const item of flow[type].filter(x => inView(x.project, scope))) {
      const source = item.id || [item.cardId, item.stepId, item.actionId].filter(Boolean).join('/');
      add(
        {
          id: `workflow-question:${source}`,
          group: 'answer',
          at: item.at || '',
          title: item.title || '',
          source: L('流程問答', 'Workflow question'),
          focusKey: `f:${source}`,
          actions: () => (
            <div className="attention-direct">
              <FlowSection flow={{ ...emptyFlow, [type]: [item] }} {...flowProps} />
            </div>
          ),
        },
        item.cardId,
        item.stepId,
      );
    }
  }
  for (const item of reviews)
    add(
      {
        id: `review:${item.roundId || item.cardId}`,
        group: 'verify',
        at: item.at || '',
        title: item.title,
        source: L('程式審查', 'Code review'),
        focusKey: `r:${item.cardId}`,
        actions: openDetail => (
          <>
            <VerifyEvidence
              card={todo.input.cards.find(card => card.cardId === item.cardId) || item}
              openCard={actions.openCard}
            />
            <button type="button" className="btn small" onClick={openDetail}>
              {L('審查', 'Review')}
            </button>
          </>
        ),
        content: (
          <ReviewSection
            items={[item]}
            writes={writes}
            actions={actions}
            onNeedsCommit={retainReviewCommit}
          />
        ),
      },
      item.cardId,
    );
  for (const item of reviewFollowups.filter(item => inView(item.project, scope)))
    add(
      {
        id: `review-commit:${item.roundId || item.cardId}`,
        group: 'approve',
        at: item.at || '',
        title: L(`審查已通過 · ${item.title}`, `Review passed · ${item.title}`),
        source: L('程式審查', 'Code review'),
        actions: () => (
          <span data-rv-done={item.cardId}>
            <button
              type="button"
              className="btn small primary"
              data-rv-commit={item.cardId}
              onClick={() => {
                void approveReviewedCommit(item, writes)
                  .then(() => {
                    setReviewFollowups(old => old.filter(other => other !== item));
                    void writes.refresh();
                  })
                  .catch(error => toast(error.message));
              }}
            >
              {L('同意 commit', 'Approve commit')}
            </button>
          </span>
        ),
      },
      item.cardId,
    );
  for (const item of sugg)
    add(
      {
        id: `suggestion:${item.suggestionId}`,
        group: 'answer',
        at: item.createdAt || '',
        title: suggestionTitle(item, t),
        source: L('建議', 'Suggestion'),
        focusKey: `s:${item.suggestionId}`,
        actions: detailButton,
        content: <SuggestionSection items={[item]} meId={meId} writes={writes} actions={actions} />,
      },
      item.card?.cardId,
    );
  for (const item of joins)
    add({
      id: `join:${item.id}`,
      group: 'approve',
      at: item.createdAt,
      title: `${item.name} · ${item.projectName}`,
      source: L('加入申請', 'Join request'),
      focusKey: `j:${item.id}`,
      actions: () => (
        <div className="attention-direct">
          <LeadSection joins={[item]} skills={[]} {...leadProps} />
        </div>
      ),
      content: (
        <div className="attention-context">
          <p>{item.note || item.projectName}</p>
        </div>
      ),
    });
  for (const item of skills)
    add({
      id: `skill:${item.skillId}`,
      group: 'approve',
      at: item.uploadedAt,
      title: `${item.name} v${item.version}`,
      source: L('技能審查', 'Skill review'),
      focusKey: `k:${item.skillId}`,
      actions: () => (
        <div className="attention-direct">
          <LeadSection joins={[]} skills={[item]} {...leadProps} />
        </div>
      ),
    });
  if (showProjectRequests)
    for (const item of todo.requests.items)
      add({
        id: `project-request:${item.id}`,
        group: 'approve',
        at: item.createdAt,
        title: item.name,
        source: L('建立專案申請', 'Project request'),
        actions: () => (
          <button
            type="button"
            className="btn small"
            data-review-request={item.id}
            onClick={() => actions.projectRequests(item.id)}
          >
            {L('審核', 'Review')}
          </button>
        ),
        content: (
          <div className="attention-context">
            <p>{item.reason || item.name}</p>
          </div>
        ),
      });
  rows.sort(
    (a, b) => (newest ? b.at.localeCompare(a.at) : a.at.localeCompare(b.at)) || a.id.localeCompare(b.id),
  );
  const { closed, markHandled } = useClosedAttention(rows, todo.ready, scope, meId, todo.input.cards);
  const openIds = new Set(rows.map(row => row.id));
  const renderRows = (group: Category) => (
    <>
      {rows
        .filter(row => row.group === group)
        .map(row => (
          <AttentionRow row={row} key={row.id} initiallyOpen={focus?.key === row.focusKey} />
        ))}
      {closed
        .filter(row => row.group === group && !openIds.has(row.id))
        .map(row => (
          <ClosedAttentionRow key={row.id} row={row} />
        ))}
    </>
  );
  const countByCategory = {
    answer: rows.filter(row => row.group === 'answer').length,
    verify: rows.filter(row => row.group === 'verify').length,
    approve:
      rows.filter(row => row.group === 'approve').length +
      (showProjectRequests ? todo.requests.total - todo.requests.items.length : 0),
  };
  const count = Object.values(countByCategory).reduce((a, b) => a + b, 0);
  const title = {
    answer: L('要回答', 'Answer'),
    verify: L('要驗收', 'Verify'),
    approve: L('要同意', 'Approve'),
  };
  const groupVisible = (group: Category) =>
    (category === 'all' || category === group) &&
    (countByCategory[group] > 0 || closed.some(row => row.group === group));
  const topPage = document.getElementById('tb-page');
  const notices = noteList(todo.input, scope);
  const accountNotices = todo.notes?.account ?? [];
  const directNotices = todo.input.notices.filter(n => n.dm && inView(n.project, scope));
  const notificationCount = notices.length + accountNotices.length + directNotices.length;
  const sources = [
    ...todo.sources,
    {
      label: L('待回覆分類', 'Response categories'),
      failed: responses.isError,
      pending: responses.isPending,
      available: responses.data !== undefined,
      retry: responses.refetch,
    },
  ];
  const failed = sources.filter(source => source.failed);
  const pending = sources.some(source => source.pending);
  const settled = !pending && !failed.length;
  const unavailable = failed.length > 0 && !pending && !sources.some(source => source.available);
  const confirmedEmpty = settled && !count;
  const loadedCount = L(`${count} 件`, `${count} items`);
  const loadingText = L('載入中…', 'Loading…');
  const failureLabels = failed.map(source => source.label);
  const countText = unavailable
    ? L('載入失敗', 'Loading failed')
    : failed.length
      ? L(`${loadedCount}（部分資料未載入）`, `${loadedCount} (some sources failed)`)
      : pending
        ? count
          ? L(`${loadedCount}（${loadingText}）`, `${loadedCount} (${loadingText})`)
          : loadingText
        : confirmedEmpty
          ? L('目前沒有', 'Nothing right now')
          : loadedCount;
  const statusText = failed.length
    ? L(
        `${countText}。未載入：${failureLabels.join('、')}，可以重試。`,
        `${countText}. Failed sources: ${failureLabels.join(', ')}. Retry is available.`,
      )
    : countText;
  const verifySection = (
    <VerifySection cards={verify} todo={todo} view={scope} writes={writes} actions={actions} />
  );

  return (
    <div id="page-work" data-testid="inbox-page">
      <div className="work-head">
        <div className="work-title">
          <h2>{t('要你處理')}</h2>
          <span className="muted small">{countText}</span>
        </div>
      </div>
      <span className="sr-only" role="status" aria-atomic="true" data-inbox-status>
        {statusText}
      </span>
      {topPage &&
        createPortal(
          <span className="tb-sub" data-tb-inbox-count title={countText}>
            {countText}
          </span>,
          topPage,
        )}
      {!!failed.length && (
        <div className={`inbox-fetch-notice${unavailable ? ' inbox-fetch-failed' : ''}`}>
          <div>
            <strong>
              {unavailable
                ? L('要你處理沒載到', 'Could not load to-dos')
                : L('部分待辦沒載到', 'Some to-dos did not load')}
            </strong>
            <p>
              {unavailable
                ? L('這不代表沒事。請重試載入。', 'There may still be items to handle. Try loading again.')
                : L('已載入的待辦照常顯示。', 'You can still use the items that have loaded.')}
            </p>
          </div>
          {unavailable ? (
            <div className="inbox-fetch-actions">
              <span>{failureLabels.join(L('、', ', '))}</span>
              <button
                className="btn primary small"
                type="button"
                onClick={() => {
                  for (const source of failed) void source.retry();
                }}
              >
                {L('全部重試', 'Retry all')}
              </button>
            </div>
          ) : (
            <ul role="list">
              {failed.map(source => (
                <li key={source.label}>
                  <span>{source.label}</span>
                  <button
                    className="btn small"
                    type="button"
                    aria-label={L(`重試${source.label}`, `Retry ${source.label}`)}
                    onClick={() => void source.retry()}
                  >
                    {L('重試', 'Retry')}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {pending && !count && !closed.length && !failed.length && (
        <div className="inbox-fetch-skeleton" aria-hidden="true">
          <div />
          <div />
          <div />
        </div>
      )}
      {focus?.acceptOnly ? (
        verifySection
      ) : (
        <>
          <div className="attention-filters" role="group" aria-label={L('待回覆類別', 'Response categories')}>
            <button
              type="button"
              className="btn small"
              aria-pressed={category === 'all'}
              onClick={() => setCategory('all')}
            >
              {L('全部', 'All')} {count}
            </button>
            {categories.map(group => (
              <button
                key={group}
                type="button"
                className="btn small"
                aria-pressed={category === group}
                onClick={() => setCategory(group)}
              >
                {title[group]} {countByCategory[group]}
              </button>
            ))}
            {view === 'hub' && (
              <select
                aria-label={L('篩選專案', 'Filter by project')}
                value={project}
                onChange={e => setProject(e.target.value)}
              >
                <option value="">{L('全部專案', 'All projects')}</option>
                {todo.input.projects
                  .filter(p => todo.input.mine.includes(p.id))
                  .map(p => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </select>
            )}
            <select
              aria-label={L('排序', 'Sort')}
              value={newest ? 'newest' : 'oldest'}
              onChange={e => setNewest(e.target.value === 'newest')}
            >
              <option value="oldest">{L('等最久的在前', 'Longest waiting first')}</option>
              <option value="newest">{L('最新的在前', 'Newest first')}</option>
            </select>
            <button type="button" className="btn small" aria-pressed={batch} onClick={() => setBatch(!batch)}>
              {L('批次處理', 'Batch actions')}
            </button>
            {!!notificationCount && (
              <button
                type="button"
                className="btn small"
                data-inbox-notices=""
                onClick={() => setShowNotices(true)}
              >
                {L(`通知 ${notificationCount}`, `${notificationCount} notifications`)}
              </button>
            )}
          </div>
          {settled &&
            !(category === 'all'
              ? count || closed.length
              : countByCategory[category] || closed.some(row => row.group === category)) && (
              <section className="wpanel inbox-confirmed-empty">
                <p className="muted">{t('目前沒有要你處理的事。')}</p>
              </section>
            )}
          {groupVisible('answer') && (
            <Section
              className="attention-group"
              dot="attention-answer"
              title={title.answer}
              count={countByCategory.answer}
            >
              {batch ? (
                <>
                  <FlowSection
                    flow={flow}
                    cards={flowCards.filter(c => stepGroup(c.flow) === 'answer')}
                    {...flowProps}
                  />
                  <AskSection items={asks} todo={todo} writes={writes} actions={actions} />
                  <DecisionSection cards={decisions} meId={meId} writes={writes} actions={actions} />
                  <ConfirmSection
                    items={answerConfirms}
                    texts={todo.input.texts}
                    me={me}
                    writes={writes}
                    actions={actions}
                  />
                  <SuggestionSection items={sugg} meId={meId} writes={writes} actions={actions} />
                </>
              ) : (
                renderRows('answer')
              )}
            </Section>
          )}
          {groupVisible('verify') && (
            <Section
              className="attention-group attention-group-verify"
              dot="attention-verify"
              title={title.verify}
              count={countByCategory.verify}
            >
              {batch ? (
                <>
                  <ReviewSection items={reviews} writes={writes} actions={actions} />
                  <FlowSection
                    flow={emptyFlow}
                    cards={flowCards.filter(c => stepGroup(c.flow) === 'verify')}
                    {...flowProps}
                  />
                  {verifySection}
                </>
              ) : (
                renderRows('verify')
              )}
            </Section>
          )}
          {groupVisible('approve') && (
            <Section
              className="attention-group"
              dot="attention-approve"
              title={title.approve}
              count={countByCategory.approve}
            >
              <div data-request-inbox={showProjectRequests ? '' : undefined}>
                {showProjectRequests && todo.requests.total > 0 && (
                  <div className="attention-project-tools">
                    <span className="sr-only" data-request-total="">
                      {todo.requests.total}
                    </span>
                    {todo.requests.hasMore && (
                      <button
                        type="button"
                        className="btn small"
                        data-request-more=""
                        disabled={todo.requests.loadingMore}
                        onClick={todo.requests.loadMore}
                      >
                        {L('載入更多', 'Load more')}
                      </button>
                    )}
                  </div>
                )}
                {batch ? (
                  <>
                    <FlowSection
                      flow={emptyFlow}
                      cards={flowCards.filter(c => stepGroup(c.flow) === 'approve')}
                      {...flowProps}
                    />
                    <LeadSection
                      joins={joins}
                      skills={skills}
                      meId={meId}
                      todo={todo}
                      writes={writes}
                      actions={actions}
                    />
                    <ConfirmSection
                      items={approvalConfirms}
                      texts={todo.input.texts}
                      me={me}
                      writes={writes}
                      actions={actions}
                    />
                  </>
                ) : (
                  renderRows('approve')
                )}
              </div>
            </Section>
          )}
        </>
      )}
      {showNotices && (
        <Modal
          title={L('通知', 'Notifications')}
          onClose={() => setShowNotices(false)}
          contentProps={{ 'data-inbox-notice-dialog': '' }}
        >
          <DmSection items={directNotices} writes={writes} actions={actions} />
          <NotesSection
            list={notices}
            account={accountNotices}
            more={todo.notes?.more ?? 0}
            todo={todo}
            writes={writes}
            actions={actions}
            openQa={id => {
              setShowNotices(false);
              setQa(id);
            }}
          />
          {!notificationCount && <p>{L('目前沒有未讀通知。', 'No unread notifications.')}</p>}
        </Modal>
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
