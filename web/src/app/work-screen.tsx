// 工作頁的接線：開別區的彈窗
import { useState } from 'react';
import { WorkPage } from '../features/board/pages/work-page';
import { NewCardModal } from '../features/card';
import { useParticipants, useProjects } from '../shared/api/queries';
import type { Me } from '../shared/api/types';
import type { Suggestion } from '../shared/cards';
import { useMyProjects } from '../shared/permissions/projects';

interface Props {
  me: Me;
  project: string;
  openCard: (cardId: string) => void;
  goMessages: (project?: string | null) => void;
}

export function WorkScreen({ me, project, openCard, goMessages }: Props) {
  const projects = useProjects().data?.items ?? [];
  const mine = useMyProjects(me).mine;
  const participants = useParticipants().data ?? [];
  const [newCard, setNewCard] = useState<{ suggestion?: Suggestion } | null>(null);
  return (
    <>
      <WorkPage
        me={me}
        project={project}
        openCard={openCard}
        newCard={() => setNewCard({})}
        editSuggestion={suggestion => setNewCard({ suggestion })}
        goMessages={goMessages}
      />
      {newCard && (
        <NewCardModal
          meId={me.participantId}
          projects={projects.filter(p => mine.includes(p.id))}
          defaultProject={project}
          participants={participants}
          suggestion={newCard.suggestion}
          onClose={() => setNewCard(null)}
        />
      )}
    </>
  );
}
