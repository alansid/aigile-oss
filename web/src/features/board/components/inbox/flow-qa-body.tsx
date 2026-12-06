// 問答頁的內容：需求原文、題目／重點／草稿、誰回過
import { L } from '../../../../shared/i18n';

export interface Answer {
  id: string;
  choice?: number;
  text?: string;
}
interface Named {
  name?: string;
  by?: { name?: string };
}
export interface FlowQa {
  kind: 'ask' | 'restate' | 'draft';
  project: string;
  state: string;
  round?: number;
  maxRounds?: number;
  askedBy?: { name?: string };
  request: { title: string; text?: string };
  questions?: { id: string; text: string; why?: string; optional?: boolean; options?: string[] }[];
  points?: { text: string; assumed?: boolean }[];
  text?: string;
  answeredBy?: Named[];
  confirms?: Named[];
  fixes?: { by?: { name?: string }; reason?: string }[];
  mine?: { answers?: Answer[]; draft?: Answer[]; answered?: boolean };
  canAnswer?: boolean;
  canConfirm?: boolean;
  delegated?: { ownerName: string } | null;
}

export function FlowQaBody({ data: d, answers, onAnswer }: Props) {
  const locked = !d.canAnswer;
  const people = (list: Named[] | undefined, label: string) =>
    !!list?.length && (
      <p className="muted small">
        {label}
        {list
          .map(x => x.name || x.by?.name)
          .filter(Boolean)
          .join('、')}
      </p>
    );
  return (
    <>
      <section className="qa-req">
        <b>{d.request.title}</b>
        {d.request.text && <p>{d.request.text}</p>}
        <p className="muted small">
          {d.askedBy?.name && `${d.askedBy.name} · `}
          {L('第 ', 'Round ')}
          {d.round || 1}
          {L(' 輪', '')}
          {!!d.maxRounds && L(`（最多 ${d.maxRounds} 輪）`, ` of ${d.maxRounds}`)}
        </p>
      </section>
      {d.delegated && (
        <p className="flow-delegate-note">
          {L(
            `你正在代 ${d.delegated.ownerName} 確認`,
            `You are confirming on behalf of ${d.delegated.ownerName}`,
          )}
        </p>
      )}
      {d.kind === 'ask' ? (
        <>
          <form id="flow-qa" className="stack" onSubmit={e => e.preventDefault()}>
            {d.questions?.map((q, i) => (
              <fieldset key={q.id} className="qa-q">
                <legend>
                  {i + 1}. <span>{q.text}</span>
                  {q.optional && <small className="muted"> {L('（可以不答）', '(optional)')}</small>}
                </legend>
                {q.why && <p className="muted small">{q.why}</p>}
                {q.options?.map((option, n) => (
                  <label key={n}>
                    <input
                      type="radio"
                      name={`q_${q.id}`}
                      value={n}
                      disabled={locked}
                      checked={answers[q.id]?.choice === n}
                      onChange={() => onAnswer(q.id, { ...answers[q.id], id: q.id, choice: n })}
                    />{' '}
                    <span>{option}</span>
                  </label>
                ))}
                <textarea
                  name={`t_${q.id}`}
                  rows={2}
                  maxLength={1000}
                  aria-label={L('補充或自己寫', 'Add or write your own')}
                  placeholder={
                    q.options?.length
                      ? L('補充，或都不對就自己寫', 'Add, or write your own')
                      : L('寫在這裡', 'Write here')
                  }
                  disabled={locked}
                  value={answers[q.id]?.text ?? ''}
                  onChange={e => onAnswer(q.id, { ...answers[q.id], id: q.id, text: e.target.value })}
                />
              </fieldset>
            ))}
          </form>
          {people(d.answeredBy, L('已經回答：', 'Answered: '))}
        </>
      ) : (
        <>
          {d.kind === 'restate' ? (
            <ol className="qa-points">
              {d.points?.map((p, i) => (
                <li key={i}>
                  <span>{p.text}</span>
                  {p.assumed && <small className="wf-tag warn"> {L('假設，沒人答過', 'Assumed')}</small>}
                </li>
              ))}
            </ol>
          ) : (
            <div className="qa-draft">{d.text || ''}</div>
          )}
          {people(d.confirms, L('已經確認：', 'Confirmed: '))}
          {d.fixes?.map((f, i) => (
            <p key={i} className="rv-comment bad">
              <span>{f.by?.name || ''}</span>：<span>{f.reason || ''}</span>
            </p>
          ))}
        </>
      )}
    </>
  );
}
interface Props {
  data: FlowQa;
  answers: Record<string, Answer>;
  onAnswer: (id: string, answer: Answer) => void;
}
