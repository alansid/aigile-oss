import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../../../shared/api/api';
import { keys } from '../../../../shared/api/keys';
import { parseQuestions } from '../../../../shared/auth-reply/logic';
import { L } from '../../../../shared/i18n';
import { ReplyUndo, useUndoableReply } from '../../../../shared/ui/undo-reply';
import { toast } from '../../../../shared/ui/toast';
import type { InboxWrites } from '../../inbox-queries';
import { ReasonModal } from '../reason-modal';
import { answerConfirm } from './answer';

export function AttentionMessageActions({
  messageId,
  meId,
  approve,
  text,
  writes,
  openDetail,
}: {
  messageId: string;
  meId: string;
  approve?: boolean;
  text?: string;
  writes: InboxWrites;
  openDetail: () => void;
}) {
  const undo = useUndoableReply();
  const [declining, setDeclining] = useState(false);
  const [choice, setChoice] = useState<string>();
  const [busy, setBusy] = useState(false);
  const question = text ? parseQuestions(text) : [];
  const choices = !approve && question.length === 1 ? (question[0]?.opts ?? []) : [];
  const key = `m:${messageId}` as const;
  const message = useQuery({
    queryKey: [...keys.messages(), 'one', messageId],
    queryFn: () => api<{ replyFrom?: string[] }>(`/api/messages/${encodeURIComponent(messageId)}`),
    enabled: !!choices.length,
  }).data;
  const send = (text: string) =>
    answerConfirm(
      {
        itemKey: key,
        kind: 'confirm',
        action: 'send',
        text,
        recipients: [],
        requestId: `req_${crypto.randomUUID()}`,
      },
      messageId,
      meId,
      writes,
    );
  const select = async (value: string, label: string) => {
    if (!message?.replyFrom?.includes(meId)) return openDetail();
    setBusy(true);
    setChoice(`${value} ${label}`);
    try {
      if (await undo.wait()) await send(`選 ${value}`);
    } catch (error) {
      toast((error as Error).message);
    } finally {
      setBusy(false);
    }
  };
  if (undo.pending) return <ReplyUndo cancel={undo.cancel} answer={choice} />;
  return (
    <>
      {approve ? (
        <>
          <button type="button" className="btn small primary" onClick={openDetail}>
            {L('同意', 'Approve')}
          </button>
          <button type="button" className="btn small attention-reject" onClick={() => setDeclining(true)}>
            {L('不同意', 'Decline')}
          </button>
        </>
      ) : (
        <>
          {choices.map(option => (
            <button
              type="button"
              key={option.key}
              className="btn small"
              disabled={busy}
              onClick={() => void select(option.key, option.label)}
            >
              {option.key} {option.label}
            </button>
          ))}
          <button type="button" className="btn small" onClick={openDetail}>
            {L('寫回覆', 'Write a reply')}
          </button>
        </>
      )}
      {declining && (
        <ReasonModal
          onClose={() => setDeclining(false)}
          request={{
            title: L('不同意這項請示', 'Decline this approval'),
            label: L('不同意的原因（必填）', 'Reason for declining (required)'),
            emptyText: L('請寫不同意的原因', 'Enter a reason for declining'),
            confirm: L('送出不同意', 'Send decline'),
            danger: true,
            submit: reason => send(`不同意。${reason}`), // i18n-ok：寫入群組的固定回覆格式
          }}
        />
      )}
    </>
  );
}
