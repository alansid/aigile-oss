// 跟一隻 AI 的對話（舊版 renderDmPanel 的對話頁）
import { useQuery } from '@tanstack/react-query';
import { Fragment, useEffect, useState } from 'react';
import { api } from '../../../shared/api/api';
import type { Participant } from '../../../shared/api/types';
import { t } from '../../../shared/i18n';
import { useTeamStatus } from '../../../shared/todo';
import { Avatar } from '../../../shared/ui/avatar';
import { toast } from '../../../shared/ui/toast';
import { aiNow, type AiMember } from '../dm-logic';
import { useDmRead } from '../dm-queries';
import { openDmPanel } from '../dm-store';
import { useDmThread, useRoleProposalAction } from '../queries';
import { DmBubble } from './dm-bubble';
import { DmComposer } from './dm-composer';
import { RoleProposalDialog } from './role-proposal-dialog';
import { useCardRefs } from './use-card-refs';
import { useStickToBottom } from './use-stick-to-bottom';

/** 雲端 AI 正在跑一輪（舊版 cloudBusyIds）；不是雲端 AI 就不問 */
function useCloudBusy(ai: Participant) {
  const cloud = !!(ai as Participant & { cloud?: unknown }).cloud;
  const busy = useQuery({
    queryKey: ['cloud-ai', 'busy'],
    queryFn: () => api<{ items?: { participantId: string }[] }>('/api/cloud-ai/busy'),
    enabled: cloud,
    refetchInterval: 3000,
  });
  return cloud && !!busy.data?.items?.some(x => x.participantId === ai.participantId);
}

function StatusLine({ ai, project }: { ai: Participant; project: string }) {
  const aiId = ai.participantId;
  const busy = useCloudBusy(ai);
  const team = useTeamStatus().data;
  const { byId, refsIn } = useCardRefs();
  const member = team?.members?.find(m => m.participantId === aiId) as AiMember | undefined;
  const now = busy ? { kind: 'work' as const } : aiNow(member, aiId, project, byId, refsIn);
  const text =
    now.kind === 'work'
      ? t(`在做${'cardId' in now && now.cardId ? ' ' + now.cardId : ''}，下次醒來會先看私訊`)
      : t(now.kind === 'idle' ? '待命，有新私訊會叫醒它' : '目前離線，上線後會看到');
  return (
    <span id="dm-status" role="status">
      {text}
    </span>
  );
}

interface Props {
  ai: Participant;
  meId: string;
  human: boolean;
  project: string;
  prefill: string;
  myProjects: string[];
}

export function DmThread({ ai, meId, human, project, prefill, myProjects }: Props) {
  const aiId = ai.participantId;
  const threadQ = useDmThread(aiId);
  const items = threadQ.data?.items;
  const [listRef, onListScroll] = useStickToBottom(aiId, items?.length ?? 0);
  const [openProposal, setOpenProposal] = useState<string | null>(null);
  const proposalAction = useRoleProposalAction(aiId, id =>
    setOpenProposal(current => (current === id ? null : current)),
  );
  useDmRead(aiId, meId, items, threadQ.dataUpdatedAt);
  useEffect(() => {
    if (threadQ.error) toast((threadQ.error as Error).message);
  }, [threadQ.error]);

  const canSend = threadQ.data?.canSend !== false;
  const opened = items?.find(d => d.roleProposal?.proposalId === openProposal)?.roleProposal;

  return (
    <div className="dm-page">
      <div className="dm-top">
        <button
          type="button"
          className="icon-btn dm-back"
          data-dm-back
          aria-label={t('回私訊清單')}
          onClick={() => openDmPanel(null)}
        >
          ‹
        </button>
        <Avatar of={ai} />
        <div className="dm-who">
          <b>{ai.name}</b>
          <span className="muted small">
            {t('只有你和它看得到 ·')} <StatusLine ai={ai} project={project} />
          </span>
          <span className="muted small dm-tip">{t('定案的事請寫回卡片，團隊才看得到')}</span>
        </div>
      </div>
      <div className="dm-list" id="dm-list" aria-live="polite" ref={listRef} onScroll={onListScroll}>
        {items?.map((d, i) => (
          <Fragment key={d.dmId}>
            <DmBubble
              message={d}
              next={items[i + 1]}
              aiId={aiId}
              meId={meId}
              human={human}
              project={project}
              proposalAction={proposalAction}
              onOpenProposal={setOpenProposal}
            />
          </Fragment>
        ))}
        {items && !items.length && (
          <p className="muted small dm-empty">{t('還沒有私訊。有新私訊會叫醒它。')}</p>
        )}
      </div>
      <DmComposer
        aiId={aiId}
        name={ai.name}
        project={project}
        myProjects={myProjects}
        loaded={!!threadQ.data}
        canSend={canSend}
        prefill={prefill}
        onSent={() =>
          requestAnimationFrame(() => {
            const list = listRef.current;
            if (list) list.scrollTop = list.scrollHeight;
          })
        }
      />
      <p className="muted small" id="dm-note">
        {canSend ? '' : t(threadQ.data?.reason ?? '')}
      </p>
      {opened && (
        <RoleProposalDialog
          key={opened.proposalId}
          proposal={opened}
          human={human}
          action={proposalAction}
          onClose={() => setOpenProposal(null)}
        />
      )}
    </div>
  );
}
