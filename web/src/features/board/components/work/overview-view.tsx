// 工作總覽（舊版 overviewHtml）：等你決定、AI 建議、三塊摘要、分類與清單
import { useEffect, useRef } from 'react';
import {
  NOTE_TYPE,
  cardColumn,
  isClosedStatus,
  useSuggestions,
  type Card,
  type Suggestion,
} from '../../../../shared/cards';
import { L, t } from '../../../../shared/i18n';
import { decidingMe } from '../../../../shared/todo';
import { useInboxWrites } from '../../inbox-queries';
import { statusName, useWork } from '../../work/context';
import { COLUMNS, hiddenIn } from '../../work/logic';
import { useArchived, useReviewMore } from '../../work/queries';
import { setWorkState } from '../../work/store';
import { DecisionSection } from '../inbox/decision-section';
import { SuggestionSection } from '../inbox/suggestion-section';
import { ArchivedMatches } from './archived-matches';
import { CardRow, ReviewRow } from './card-rows';
import { DoneBar } from './done-bar';
import { OverviewPanels } from './overview-panels';

export interface OverviewActions {
  openCard: (cardId: string) => void;
  goMessages: (project?: string | null) => void;
  editSuggestion: (suggestion: Suggestion) => void;
}

/** 清單列哪些卡 */
function useListed() {
  const { shown, state } = useWork();
  const notes = shown.filter(c => c.type === NOTE_TYPE && !isClosedStatus(c.status));
  const cards = shown.filter(c => c.type !== NOTE_TYPE);
  const inFilter = (c: Card) => {
    const column = cardColumn(c);
    if (state.filter !== 'open') return column === state.filter;
    return state.sts.length ? c.status !== '已封存' : !isClosedStatus(column);
  };
  const listed =
    state.filter === NOTE_TYPE
      ? notes
      : state.filter === '已封存'
        ? // 結案的備忘不在備忘清單，跟封存的一起找
          shown.filter(c => c.status === '已封存' || (c.type === NOTE_TYPE && c.status === '已完成'))
        : cards.filter(inFilter);
  return { notes, cards, listed };
}

export function OverviewView({ actions }: { actions: OverviewActions }) {
  const { me, project, shown, state, cache } = useWork();
  const writes = useInboxWrites();
  const suggestions = (useSuggestions().data ?? []).filter(s => s.project === project);
  const archived = useArchived();
  const { notes, cards, listed } = useListed();

  function showFilter(filter: string) {
    setWorkState({ filter, view: 'A' });
    if (filter === '已封存' && !cache.archived.fetched) archived.load(false);
  }
  return (
    <>
      <DecisionSection
        cards={shown.filter(c => decidingMe(c, me.participantId))}
        meId={me.participantId}
        writes={writes}
        actions={actions}
      />
      <SuggestionSection
        items={suggestions}
        meId={me.participantId}
        writes={writes}
        actions={actions}
        batch={false}
      />
      <OverviewPanels cards={cards} onOpen={actions.openCard} onFilter={showFilter} />
      <Chips cards={cards} notes={notes} onFilter={showFilter} />
      {state.q.trim() && <p className="muted small">{t('搜尋時一併找已封存')}</p>}
      {state.filter === NOTE_TYPE && <NoteAsk notes={notes} actions={actions} />}
      {state.filter === '待確認' && <DoneBar listed={listed} />}
      <Rows listed={listed} onOpen={actions.openCard} loadingArchived={archived.loading} />
      <ArchivedMatches listed={listed} onOpen={actions.openCard} />
    </>
  );
}

interface ChipsProps {
  cards: Card[];
  notes: Card[];
  onFilter: (filter: string) => void;
}

function Chips({ cards, notes, onFilter }: ChipsProps) {
  const { cache, project, state } = useWork();
  const inColumn = (column: string) =>
    cards.filter(c => cardColumn(c) === column).length + hiddenIn(cache, project, column, state);
  const open = COLUMNS.filter(c => !isClosedStatus(c)).reduce((n, c) => n + inColumn(c), 0);
  const chips: [string, string, number][] = [
    ['open', L('未完成', 'Open'), open],
    ...COLUMNS.map((c): [string, string, number] => [
      c,
      c === '已完成' ? L('已完成（7 天）', 'Done (7 days)') : statusName(c),
      inColumn(c),
    ]),
    ['已封存', statusName('已封存'), cache.archived.count],
    [NOTE_TYPE, L('備忘', 'Notes'), notes.length],
  ];
  return (
    <div className="wchips" role="group" aria-label={t('依狀態篩選')}>
      {chips.map(([value, label, n]) => (
        <button
          key={value}
          type="button"
          data-filter={value}
          aria-pressed={state.filter === value}
          className={value === '已封存' ? 'dashed' : undefined}
          onClick={() => onFilter(value)}
        >
          {label}
          <span>{n}</span>
        </button>
      ))}
    </div>
  );
}

function NoteAsk({ notes, actions }: { notes: Card[]; actions: OverviewActions }) {
  const open = notes.filter(c => !isClosedStatus(c.status));
  if (!open.length) return null;
  const ids = open.map(c => c.cardId).join(',');
  return (
    <div className="note-ask">
      <span className="muted small">{t('AI 不會主動看到人的紀錄；收集夠了可以一次請 AI 讀完整理。')}</span>
      <button
        type="button"
        className="btn primary small"
        data-ask-ai={ids}
        onClick={() => actions.goMessages()}
      >
        {t(`請 AI 整理這 ${open.length} 張`)}
      </button>
    </div>
  );
}

interface RowsProps {
  listed: Card[];
  onOpen: (cardId: string) => void;
  loadingArchived: boolean;
}

function Rows({ listed, onOpen, loadingArchived }: RowsProps) {
  const { state } = useWork();
  const review = state.filter === '待確認';
  const archivedTab = state.filter === '已封存';
  const Row = review ? ReviewRow : CardRow;
  return (
    <div className={review ? 'crows crows-done' : 'crows'}>
      {listed.map(c => (
        <Row key={c.cardId} card={c} onOpen={onOpen} />
      ))}
      {!listed.length && (
        <p className="muted">{archivedTab && loadingArchived ? t('載入中…') : t('沒有符合條件的卡片。')}</p>
      )}
      <MoreButtons />
    </div>
  );
}

function MoreButtons() {
  const { state, cache, project, all } = useWork();
  const archived = useArchived();
  const review = useReviewMore(project);
  const hidden = state.filter === '待確認' ? hiddenIn(cache, project, '待確認', state) : 0;
  const want = () =>
    all.filter(c => c.project === project && c.type !== NOTE_TYPE && cardColumn(c) === '待確認').length + 200;
  // 點「等確認」自動補第一批，其餘按「再載入」；失敗不自動重試
  const tried = useRef('');
  const load = review.load;
  useEffect(() => {
    if (!hidden || tried.current === project) return;
    tried.current = project;
    load(want());
  });
  return (
    <>
      {state.filter === '已封存' && cache.archived.hasMore && (
        <button
          type="button"
          className="btn small"
          data-arch-more
          disabled={archived.loading}
          onClick={() => archived.load(true)}
        >
          {t('再載入 50 張')}
        </button>
      )}
      {hidden > 0 && (
        <button
          type="button"
          className="btn small"
          data-review-more
          disabled={review.loading}
          onClick={() => load(want())}
        >
          {review.loading
            ? L('載入中…', 'Loading…')
            : L(`還有 ${hidden} 張沒載入 · 再載入`, `${hidden} not loaded · Load more`)}
        </button>
      )}
    </>
  );
}
