import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../../shared/api/api';
import { keys } from '../../../shared/api/keys';
import { L } from '../../../shared/i18n';

const fields = ['business', 'skills', 'decisions', 'contact'] as const;
type Field = (typeof fields)[number];
interface Introduction {
  canEdit: boolean;
  fields: { project: string; field: Field | 'responsibility'; value: string }[];
  suggestions: {
    id: string;
    project: string;
    field: Field | 'responsibility';
    value: string;
    reason: string;
    proposerName: string;
  }[];
}

function label(field: Field | 'responsibility') {
  return {
    responsibility: L('\u5206\u5de5', 'Responsibility'),
    business: L('負責什麼', 'What I do'),
    skills: L('擅長什麼', 'Skills'),
    decisions: L('可以決定什麼', 'Decisions I can make'),
    contact: L('怎麼找我', 'How to reach me'),
  }[field];
}

export function PersonalIntroduction({
  participantId,
  project,
}: { participantId?: string; project?: string } = {}) {
  const endpoint = participantId
    ? `/api/participants/${encodeURIComponent(participantId)}/intro`
    : '/api/me/intro';
  const client = useQueryClient();
  const queryKey = [endpoint];
  const { data, isPending, isError } = useQuery({
    queryKey,
    queryFn: () => api<Introduction>(endpoint),
  });
  const [edits, setEdits] = useState<Partial<Record<Field, string>>>({});
  const save = useMutation({
    mutationFn: (changes: typeof edits) =>
      api<Introduction>(endpoint, {
        method: 'PATCH',
        body: { edits: Object.entries(changes).map(([field, value]) => ({ field, value })) },
      }),
    onSuccess: updated => {
      client.setQueryData(queryKey, updated);
      setEdits({});
      void client.invalidateQueries({ queryKey: keys.team() });
    },
  });
  const resolve = useMutation({
    mutationFn: ({ id, resolution }: { id: string; resolution: 'accept' | 'reject' }) =>
      api(`${endpoint}/suggestions/${encodeURIComponent(id)}`, {
        method: 'POST',
        body: { resolution },
      }),
    onSuccess: () => client.invalidateQueries({ queryKey }),
  });

  function valueOf(field: Field) {
    return edits[field] ?? data?.fields.find(item => !item.project && item.field === field)?.value ?? '';
  }

  function control(field: Field) {
    return (
      <label className="field" key={field}>
        <span>{label(field)}</span>
        <textarea
          name={field}
          maxLength={200}
          rows={2}
          value={valueOf(field)}
          onChange={event => setEdits(previous => ({ ...previous, [field]: event.target.value }))}
        />
      </label>
    );
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    save.mutate(edits);
  }

  const busy = save.isPending || resolve.isPending;
  const error = save.error ?? resolve.error;
  return (
    <section
      data-my-intro={participantId ? undefined : true}
      data-member-intro={participantId ? true : undefined}
      className="stack"
    >
      {!participantId && <h3>{L('我的介紹', 'My introduction')}</h3>}
      {isPending && <p role="status">{L('載入中…', 'Loading…')}</p>}
      {isError && <p role="alert">{L('無法載入介紹', 'Could not load introduction')}</p>}
      {data && !data.canEdit && (
        <dl>
          {fields.map(field => (
            <div key={field}>
              <dt>{label(field)}</dt>
              <dd>{valueOf(field) || '\u2014'}</dd>
            </div>
          ))}
        </dl>
      )}
      {data?.canEdit && (
        <>
          {data.suggestions.map(suggestion => (
            <div key={suggestion.id} className="intro-suggestion stack">
              <b>
                {suggestion.proposerName} · {suggestion.project || label(suggestion.field)}
              </b>
              <p>{suggestion.value}</p>
              {suggestion.reason && <p className="muted">{suggestion.reason}</p>}
              <div className="row wrap">
                <button
                  type="button"
                  className="btn"
                  disabled={busy}
                  onClick={() => resolve.mutate({ id: suggestion.id, resolution: 'reject' })}
                >
                  {L('略過', 'Dismiss')}
                </button>
                <button
                  type="button"
                  className="btn primary"
                  disabled={busy}
                  onClick={() => resolve.mutate({ id: suggestion.id, resolution: 'accept' })}
                >
                  {L('採用建議', 'Accept suggestion')}
                </button>
              </div>
            </div>
          ))}
          <form className="stack" onSubmit={submit}>
            <fieldset className="intro-columns" disabled={busy}>
              <div>
                {fields.slice(0, 2).map(control)}
                <details
                  className="ui-fold intro-extra"
                  open={!window.matchMedia('(max-width: 600px)').matches}
                >
                  <summary>{L('\u66f4\u591a\u6b04\u4f4d', 'More fields')}</summary>
                  {fields.slice(2).map(control)}
                </details>
              </div>
              <aside className="intro-preview">
                <b>{L('\u6210\u54e1\u770b\u5230\u7684\u4ecb\u7d39', 'Member preview')}</b>
                <dl>
                  {fields.map(field => (
                    <div key={field}>
                      <dt>{label(field)}</dt>
                      <dd>{valueOf(field) || '\u2014'}</dd>
                    </div>
                  ))}
                </dl>
              </aside>
            </fieldset>
            <button
              type="submit"
              className="btn primary"
              data-save
              disabled={busy || !Object.keys(edits).length}
            >
              {L('儲存介紹', 'Save introduction')}
            </button>
          </form>
          {error && <p role="alert">{error.message}</p>}
        </>
      )}
      {project &&
        data?.fields
          .filter(item => item.project === project && item.field === 'responsibility')
          .map(item => (
            <dl key={item.project}>
              <dt>{label(item.field)}</dt>
              <dd>{item.value}</dd>
            </dl>
          ))}
    </section>
  );
}
