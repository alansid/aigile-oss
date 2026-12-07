// 卡片流程區的「收件整理」「先問問題」：草稿、重點直接顯示在這一步，確認／說不對跟「要你處理」走同一組 API（/api/flow-qa/:id）
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../../../shared/api/api';
import { openFlowQa } from '../../../shared/flow-qa-open';
import { keys } from '../../../shared/api/keys';
import { L } from '../../../shared/i18n';
import { toast } from '../../../shared/ui/toast';
import { ReasonModal } from '../../board/components/reason-modal';
import type { FlowAction } from '../types';

/** 這一步還有沒做完的收件整理／問答；有的話不能直接標完成 */
export function pendingAction(actions: FlowAction[] | undefined): FlowAction | undefined {
  return (actions ?? []).find(a => a.state !== 'done');
}

export function CardFlowQa({ cardId, action }: { cardId: string; action: FlowAction }) {
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [fixing, setFixing] = useState(false);
  const round = action.rounds?.at(-1);
  const intake = action.type === 'intake';
  const url = action.openId ? '/api/flow-qa/' + encodeURIComponent(action.openId) : '';

  async function send(what: 'confirm' | 'fix', body: Record<string, unknown>) {
    await api(`${url}/${what}`, { method: 'POST', body });
    toast(L('送出了，謝謝', 'Sent, thanks'));
    await Promise.all([
      client.invalidateQueries({ queryKey: keys.cardDetail(cardId) }),
      client.invalidateQueries({ queryKey: [...keys.team(), 'flow-todo'] }),
    ]);
  }
  async function confirm() {
    setBusy(true);
    try {
      await send('confirm', {});
    } catch (err) {
      toast((err as Error).message);
    }
    setBusy(false);
  }

  const fixes = round?.fixes ?? [];
  const note = (text: string) => (
    <p className="muted small" data-flow-qa-wait={action.state}>
      {text}
    </p>
  );
  const body =
    round?.kind === 'draft' ? (
      <div className="qa-draft" data-flow-qa-draft>
        {round.text || ''}
      </div>
    ) : (
      <ol className="qa-points" data-flow-qa-draft>
        {(round?.points ?? []).map((p, i) => (
          <li key={i}>
            <span>{p.text}</span>
            {p.assumed && <small className="wf-tag warn"> {L('假設，沒人答過', 'Assumed')}</small>}
          </li>
        ))}
      </ol>
    );

  let inner: React.ReactNode;
  if (action.state === 'confirming' && round) {
    const names = (round.confirms ?? []).map(c => c.by?.name).filter(Boolean);
    inner = (
      <>
        <p className="muted small">
          {intake
            ? L('收件整理已寫好，等人確認：', 'The intake draft is ready for confirmation:')
            : L('整理好的重點，等人確認：', 'Key points waiting for confirmation:')}
        </p>
        {body}
        {!!names.length && (
          <p className="muted small">
            {L('已經確認：', 'Confirmed: ')}
            {names.join('、')}
          </p>
        )}
        {action.canConfirm ? (
          <>
            <p className="muted small">
              {L(
                '確認後會鎖住這一版；之後要改得開新版。',
                'Confirming locks this version; later changes need a new version.',
              )}
            </p>
            <div className="flow-stepbox-acts" data-flow-qa-acts>
              <button
                type="button"
                className="btn small"
                data-qa="fix"
                disabled={busy}
                onClick={() => setFixing(true)}
              >
                {intake ? L('退回改…', 'Request changes…') : L('有地方不對…', 'Something is wrong…')}
              </button>
              <button
                type="button"
                className="btn small primary"
                data-qa="confirm"
                disabled={busy}
                onClick={() => void confirm()}
              >
                {intake ? L('確認並鎖版', 'Confirm and lock') : L('對，就是這樣', 'Yes, that is right')}
              </button>
            </div>
          </>
        ) : (
          note(
            L('等需要確認的人處理，你不用動。', 'Waiting for the people who confirm; nothing for you to do.'),
          )
        )}
      </>
    );
  } else if (action.state === 'waiting') {
    inner = action.canAnswer ? (
      <div className="flow-stepbox-acts">
        <button
          type="button"
          className="btn small primary"
          data-qa="answer"
          onClick={() => openFlowQa(action.openId || '')}
        >
          {L('回答問題', 'Answer the questions')}
        </button>
      </div>
    ) : (
      note(L('等人回答問題', 'Waiting for answers'))
    );
  } else if (action.state === 'escalated') {
    inner = note(L('超過退回次數，等專案負責人決定', 'Over the round limit; waiting for the project lead'));
  } else {
    // todo／fix／answered：還在等 AI 寫草稿或整理重點
    inner = (
      <>
        {note(
          intake
            ? L('等 PO 寫需求草稿', 'Waiting for the PO to write the requirement draft')
            : action.state === 'answered'
              ? L('等人把答案整理成重點', 'Waiting for the answers to be summarized')
              : L('等人先問問題', 'Waiting for the questions'),
        )}
        {fixes.map((f, i) => (
          <p key={i} className="rv-comment bad">
            <span>{f.by?.name || ''}</span>：<span>{f.reason || ''}</span>
          </p>
        ))}
      </>
    );
  }
  return (
    <div className="flow-qa-panel" data-flow-qa-panel={action.state} data-flow-qa-type={action.type}>
      {inner}
      {fixing && (
        <ReasonModal
          onClose={() => setFixing(false)}
          request={{
            title: L('哪裡不對？', 'What is wrong?'),
            label: L('寫給整理的人看（必填）', 'For the person who wrote it (required)'),
            confirm: L('送出', 'Send'),
            emptyText: L('請寫一句原因', 'Please enter a reason'),
            maxLength: 2000,
            submit: reason => send('fix', { reason }),
          }}
        />
      )}
    </div>
  );
}
