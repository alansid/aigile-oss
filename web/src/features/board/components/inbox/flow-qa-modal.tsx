// 流程問答的回答頁：只有需求原文和題目；先存著、送出、確認、說不對
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../../../shared/api/api';
import { keys } from '../../../../shared/api/keys';
import { L } from '../../../../shared/i18n';
import { Modal } from '../../../../shared/ui/modal';
import { toast } from '../../../../shared/ui/toast';
import { ReasonModal } from '../reason-modal';
import { FlowQaBody, type Answer, type FlowQa } from './flow-qa-body';

export function FlowQaModal({ id, onClose }: { id: string; onClose: () => void }) {
  const url = '/api/flow-qa/' + encodeURIComponent(id);
  const qa = useQuery({
    queryKey: [...keys.team(), 'flow-qa', id] as const,
    queryFn: () => api<FlowQa>(url),
    refetchInterval: false,
    gcTime: 0,
    retry: false,
  });
  if (qa.isError)
    return (
      <Modal title={L('流程問答', 'Workflow questions')} onClose={onClose}>
        <p className="error" role="alert">
          {qa.error.message}
        </p>
      </Modal>
    );
  return qa.data ? <Answering url={url} data={qa.data} onClose={onClose} /> : null;
}

function Answering({ url, data: d, onClose }: { url: string; data: FlowQa; onClose: () => void }) {
  const client = useQueryClient();
  const [answers, setAnswers] = useState<Record<string, Answer>>(() => {
    const prev = (d.mine?.answers?.length ? d.mine.answers : d.mine?.draft) || [];
    return Object.fromEntries(prev.map(a => [a.id, a]));
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [fixing, setFixing] = useState(false);
  const closed = d.state !== 'open';
  const can = d.kind === 'ask' ? d.canAnswer : d.canConfirm;
  const title =
    d.kind === 'ask'
      ? L('請你回答幾個問題', 'A few questions for you')
      : d.kind === 'restate'
        ? L('這樣整理對嗎？', 'Is this right?')
        : L('收件整理，請你看對不對', 'Please check this draft');
  const read = () =>
    (d.questions ?? [])
      .map(q => {
        const a = answers[q.id];
        const text = a?.text?.trim();
        return {
          id: q.id,
          ...(a?.choice !== undefined ? { choice: a.choice } : {}),
          ...(text ? { text } : {}),
        };
      })
      .filter(a => a.choice !== undefined || a.text);

  async function send(what: 'draft' | 'answer' | 'confirm' | 'fix', body: Record<string, unknown>) {
    await api(`${url}/${what}`, { method: what === 'draft' ? 'PUT' : 'POST', body });
    toast(what === 'draft' ? L('先存著了', 'Saved') : L('送出了，謝謝', 'Sent, thanks'));
    await client.invalidateQueries({ queryKey: [...keys.team(), 'flow-todo'] });
    if (what !== 'draft') onClose();
  }
  async function act(what: 'draft' | 'answer' | 'confirm') {
    let body: Record<string, unknown> = {};
    if (what !== 'confirm') {
      const list = read();
      const missing =
        what === 'answer'
          ? (d.questions ?? []).filter(q => !q.optional && !list.some(a => a.id === q.id))
          : [];
      if (missing.length)
        return setError(L('還沒答：', 'Not answered: ') + missing.map(q => q.text).join('、'));
      body = { answers: list };
    }
    setBusy(true);
    setError('');
    try {
      await send(what, body);
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }
  const button = (what: string, label: string, run: () => void, primary = false) => (
    <button
      type="button"
      className={primary ? 'btn primary' : 'btn'}
      data-qa={what}
      disabled={busy}
      onClick={run}
    >
      {label}
    </button>
  );

  return (
    <Modal title={title} size="form" onClose={onClose}>
      <p className="muted small">{d.project}</p>
      <FlowQaBody
        data={d}
        answers={answers}
        onAnswer={(id, a) => setAnswers(old => ({ ...old, [id]: { ...a, id } }))}
      />
      {closed ? (
        <p className="notice">{L('這一則已經收了，不用再回。', 'This is closed.')}</p>
      ) : (
        !can && (
          <p className="notice">
            {d.mine?.answered
              ? L('你回答過了，等其他人。', 'You have answered; waiting for others.')
              : L('這一則不是問你的，或你已經回過。', 'This is not for you, or you already replied.')}
          </p>
        )
      )}
      <p className="error" role="alert">
        {error}
      </p>
      {can && d.kind !== 'ask' && (
        <p className="muted small">
          {L(
            '確認後會鎖住這一版；之後要改得開新版。',
            'Confirming locks this version; later changes need a new version.',
          )}
        </p>
      )}
      {can && (
        <div className="row qa-acts">
          {d.kind === 'ask' ? (
            <>
              {button('draft', L('先存著', 'Save for later'), () => void act('draft'))}
              {button('answer', L('送出', 'Send'), () => void act('answer'), true)}
            </>
          ) : (
            <>
              {button(
                'fix',
                d.kind === 'draft' ? L('要改…', 'Request changes…') : L('有地方不對…', 'Something is wrong…'),
                () => setFixing(true),
              )}
              {button(
                'confirm',
                d.delegated
                  ? L(`代 ${d.delegated.ownerName} 確認`, `Confirm on behalf of ${d.delegated.ownerName}`)
                  : d.kind === 'draft'
                    ? L('確認並鎖版', 'Confirm and lock')
                    : L('對，就是這樣', 'Yes, that is right'),
                () => void act('confirm'),
                true,
              )}
            </>
          )}
        </div>
      )}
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
    </Modal>
  );
}
