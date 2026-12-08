// 工作頁：工作總覽與看板
import type { Suggestion } from '../../../shared/cards';
import { useLayoutEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { NOTE_TYPE } from '../../../shared/cards';
import type { Me } from '../../../shared/api/types';
import { BoardFlowWarning } from '../components/work/board-flow-warning';
import { BoardView } from '../components/work/board-view';
import { OverviewView } from '../components/work/overview-view';
import { AppliedChips } from '../components/work/filter-controls';
import { FilterDrawer } from '../components/work/filter-drawer';
import { WorkHead } from '../components/work/work-head';
import { useWorkData, WorkContext } from '../work/context';
import { EMPTY_FILTERS } from '../work/logic';
import { enterProject, setWorkState } from '../work/store';

interface Props {
  me: Me;
  project: string;
  openCard: (cardId: string) => void;
  newCard: () => void;
  goMessages: (project?: string | null) => void;
  editSuggestion: (suggestion: Suggestion) => void;
}

/** 看板時整頁高度固定、欄內各自捲（舊版 .page-work.is-board） */
function useBoardLayout(on: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const page = ref.current?.parentElement;
    page?.classList.toggle('is-board', on);
    return () => page?.classList.remove('is-board');
  }, [on]);
  return ref;
}

export function WorkPage({ me, project, openCard, newCard, goMessages, editSuggestion }: Props) {
  const work = useWorkData(me, project);
  const [params, setParams] = useSearchParams();
  const showNotes = params.get('notes') === '1';
  const board = work.state.view === 'B';
  const ref = useBoardLayout(board);
  useLayoutEffect(() => enterProject(project), [project]);
  useLayoutEffect(() => {
    if (!showNotes || me.memberType !== 'human') return;
    setWorkState({ ...EMPTY_FILTERS, view: 'A', filter: NOTE_TYPE });
    setParams(
      previous => {
        const next = new URLSearchParams(previous);
        next.delete('notes');
        return next;
      },
      { replace: true },
    );
  }, [showNotes, me.memberType, setParams]);
  const projectInfo = work.projects.find(item => item.id === project);
  const body = board ? (
    <BoardView key={project} onOpen={openCard} />
  ) : (
    <OverviewView key={project} actions={{ openCard, goMessages, editSuggestion }} />
  );
  return (
    <WorkContext.Provider value={work}>
      <WorkHead onNewCard={newCard} />
      <FilterDrawer />
      <AppliedChips />
      <div
        id="work-body"
        className={board ? 'react-board-body' : undefined}
        data-wb-page="work"
        data-pv={project}
        data-testid="work-page"
        ref={ref}
      >
        {board && projectInfo && (
          <BoardFlowWarning key={project} project={project} slug={projectInfo.slug || project} />
        )}
        {work.loaded && body}
      </div>
    </WorkContext.Provider>
  );
}
