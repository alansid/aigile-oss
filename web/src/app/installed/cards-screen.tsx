// app 的「卡片」：清單／看板切換、開新卡
import { useState } from 'react';
import { NewCardModal } from '../../features/card';
import { useParticipants, useProjects } from '../../shared/api/queries';
import type { Me } from '../../shared/api/types';
import { L } from '../../shared/i18n';
import { store } from '../../shared/auth/store';
import { TimelinePage } from '../../features/timeline/timeline-page';
import { useWide } from '../../features/board/work/use-wide';
import { MyCardsScreen } from '../mobile/my-cards-screen';

const VIEW_KEY = 'aigile-app-cards-view';

export function CardsScreen({
  me,
  board,
  onBoard,
  openCard,
}: {
  me: Me;
  board: boolean;
  onBoard: (board: boolean) => void;
  openCard: (cardId: string) => void;
}) {
  const people = useParticipants().data ?? [];
  const projects = useProjects().data?.items ?? [];
  const mine = projects.filter(p => me.projects?.includes(p.id) && !p.archived);
  const wide = useWide();
  const [timeline, setTimeline] = useState(false);
  const [selectedProject, setSelectedProject] = useState('');
  const project = mine.find(p => p.id === selectedProject)?.id ?? mine[0]?.id;
  const showTimeline = wide && timeline && !!project;
  const [creating, setCreating] = useState(false);
  const choose = (next: boolean) => {
    setTimeline(false);
    store.set(VIEW_KEY, next ? 'board' : 'list');
    onBoard(next);
  };
  return (
    <div className="ax-screen">
      <header className="ax-head">
        <h1>{L('卡片', 'Cards')}</h1>
        <div className="ax-toggle" role="group" aria-label={L('顯示方式', 'View')}>
          <button
            type="button"
            aria-pressed={!showTimeline && !board}
            aria-label={L('清單', 'List')}
            onClick={() => choose(false)}
          >
            ☰
          </button>
          <button
            type="button"
            aria-pressed={!showTimeline && board}
            aria-label={L('看板', 'Board')}
            onClick={() => choose(true)}
          >
            ▥
          </button>
          {wide && project && (
            <button
              className="ax-toggle-label"
              type="button"
              aria-pressed={showTimeline}
              onClick={() => setTimeline(true)}
            >
              {L('時程', 'Timeline')}
            </button>
          )}
        </div>
        <button
          type="button"
          className="ax-round"
          aria-label={L('開新卡', 'New card')}
          onClick={() => setCreating(true)}
        >
          ＋
        </button>
      </header>
      {showTimeline && project ? (
        <TimelinePage
          key={project}
          project={project}
          meId={me.participantId}
          openCard={openCard}
          projectControl={
            <select
              aria-label={L('專案', 'Project')}
              value={project}
              onChange={event => setSelectedProject(event.target.value)}
            >
              {mine.map(p => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          }
        />
      ) : (
        <MyCardsScreen me={me} openCard={openCard} board={board} />
      )}
      {creating && (
        <NewCardModal
          meId={me.participantId}
          projects={mine}
          participants={people}
          onClose={() => setCreating(false)}
          onCreated={card => openCard(card.cardId)}
        />
      )}
    </div>
  );
}

export const savedBoardView = () => store.get(VIEW_KEY) === 'board';
