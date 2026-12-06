// 私訊的一則（舊版 dmBubble）
import type { RoleProposalAction } from '../queries';
import { dmTime } from '../role-proposal';
import type { DmMessage } from '../types';
import { AvatarProposalCard } from './avatar-proposal-card';
import { DmText } from './dm-text';
import { DmWriteBack } from './dm-write-back';
import { RoleProposalCard } from './role-proposal-card';
import { useCardRefs } from './use-card-refs';

interface Props {
  message: DmMessage;
  next: DmMessage | undefined;
  aiId: string;
  meId: string;
  human: boolean;
  project: string;
  proposalAction: RoleProposalAction;
  onOpenProposal: (id: string) => void;
}

export function DmBubble({ message: d, next, ...rest }: Props) {
  const { byId, refsIn } = useCardRefs();
  const mine = d.from.participantId === rest.meId;
  const card = !!(d.proposal || d.roleProposal);
  // 同一人連續幾則只在最後一則寫時間；提案卡前後一定寫
  const showTime =
    !next ||
    next.from.participantId !== d.from.participantId ||
    card ||
    !!(next.proposal || next.roleProposal);
  const time = showTime && <div className={`dm-t${mine && !card ? ' me' : ''}`}>{dmTime(d.createdAt)}</div>;

  if (d.roleProposal)
    return (
      <>
        <div className="dm-b ai rp-wrap" id={`dm-${d.dmId}`}>
          <RoleProposalCard
            proposal={d.roleProposal}
            human={rest.human}
            busy={rest.proposalAction.isPending}
            onOpen={rest.onOpenProposal}
            onSkip={id => rest.proposalAction.mutate({ id, action: 'skip' })}
          />
        </div>
        {time}
      </>
    );
  if (d.proposal)
    return (
      <>
        <div className="dm-b ai" id={`dm-${d.dmId}`}>
          <AvatarProposalCard message={d} aiId={rest.aiId} meId={rest.meId} human={rest.human} />
        </div>
        {time}
      </>
    );
  return (
    <>
      <div className={`dm-b ${mine ? 'me' : 'ai'}`} id={`dm-${d.dmId}`}>
        {!mine && (
          <div className="dm-name">
            <b>{d.from.name}</b>
          </div>
        )}
        <DmText text={d.text} />
        {!mine && (
          <DmWriteBack
            text={d.text}
            cards={refsIn(d.text)}
            projectOf={c => byId.get(c)?.project || rest.project}
          />
        )}
      </div>
      {time}
    </>
  );
}
