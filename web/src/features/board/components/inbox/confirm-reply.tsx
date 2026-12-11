// [需確認] 列的回覆區：能授權／快速回覆就用跟訊息頁同一個元件，否則一般回覆框
import { useQuery } from '@tanstack/react-query';
import { api } from '../../../../shared/api/api';
import { keys } from '../../../../shared/api/keys';
import { useParticipants } from '../../../../shared/api/queries';
import type { Me } from '../../../../shared/api/types';
import { inlineAttachments } from '../../../../shared/attachments';
import { AuthBox, canAnswerHere, type AuthMessage } from '../../../../shared/auth-reply';
import { InlineAnswer } from '../../../../shared/inline-answer';
import { markAnswered } from '../../../../shared/todo';
import type { InboxWrites } from '../../inbox-queries';
import { answerConfirm } from './answer';

interface Props {
  messageId: string;
  me: Me;
  writes: InboxWrites;
}

export function ConfirmReply({ messageId, me, writes }: Props) {
  const people = useParticipants().data;
  const message = useQuery({
    queryKey: [...keys.messages(), 'one', messageId] as const,
    queryFn: () => api<AuthMessage>(`/api/messages/${encodeURIComponent(messageId)}`),
  }).data;
  const person = people?.find(p => p.participantId === message?.author?.participantId);
  const author = {
    name: person?.name ?? message?.author?.name ?? '?',
    memberType: person?.memberType ?? 'human',
    ownerParticipantId: person?.ownerParticipantId,
    roleKey: person?.roleKey || message?.author?.roleKey,
  };
  const viewer = { id: me.participantId, type: me.memberType, name: me.name };
  // 還沒讀到訊息和成員前不先畫一般回覆框，免得授權請示閃過另一種回覆方式
  if (!message || !people) return null;
  if (canAnswerHere(message, viewer, author, true))
    return (
      <AuthBox
        message={message}
        me={viewer}
        author={author}
        people={people}
        inbox
        onSent={() => {
          markAnswered([messageId]);
          void writes.refresh();
        }}
      />
    );
  return (
    <InlineAnswer
      itemKey={`m:${messageId}`}
      kind="confirm"
      undoReply
      meId={me.participantId}
      attachments={inlineAttachments}
      onSubmit={payload => answerConfirm(payload, messageId, me.participantId, writes)}
    />
  );
}
