// 代理同意的新增／修改表單
import { useState, type FormEvent } from 'react';
import { api } from '../../../../shared/api/api';
import { L } from '../../../../shared/i18n';
import { toast } from '../../../../shared/ui/toast';
import { scopeLabels, type Delegation, type DelegationData } from './delegation-model';

const toLocal = (value?: string) =>
  value
    ? new Date(Date.parse(value) - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16)
    : '';

/** 今天／明天／這週五的下午六點 */
function presetEnd(kind: 'today' | 'tomorrow' | 'friday') {
  const now = new Date();
  const days = { today: 0, tomorrow: 1, friday: 5 - (now.getDay() || 7) }[kind];
  const end = new Date(now);
  end.setDate(end.getDate() + days);
  end.setHours(18, 0, 0, 0);
  return { end, past: end <= now };
}

export function DelegationForm(props: {
  data: DelegationData;
  draft: Delegation | undefined;
  projName: (id: string) => string;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const { data, draft } = props;
  const [toId, setToId] = useState(draft?.toId ?? '');
  const [from, setFrom] = useState(() => toLocal(draft?.from));
  const [until, setUntil] = useState(() => toLocal(draft?.until));
  const [project, setProject] = useState(draft?.project ?? '');
  const [scope, setScope] = useState<string>(draft?.scope || 'all');
  const locked = !!draft?.active;
  const candidates = (data.humans ?? []).filter(p => !project || p.projects?.includes(project));

  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      await api('/api/me/delegation', {
        method: 'PUT',
        body: {
          id: draft?.id,
          toId,
          project,
          scope,
          from: locked ? draft?.from : from ? new Date(from).toISOString() : undefined,
          until: new Date(until).toISOString(),
        },
      });
      props.onSaved();
    } catch (err) {
      toast((err as Error).message);
    }
  }

  const presets = [
    ['today', L('到今天下班', 'Until end of today')],
    ['tomorrow', L('到明天', 'Until tomorrow')],
    ['friday', L('到這週五', 'Until Friday')],
  ] as const;

  return (
    <form className="stack" data-del-form="" onSubmit={e => void submit(e)}>
      <strong>
        {locked
          ? L('修改結束時間', 'Change end time')
          : draft
            ? L('修改排定代理', 'Edit scheduled delegation')
            : L('新增代理', 'New delegation')}
      </strong>
      <label>
        {L('代理人', 'Delegate (people only)')}
        <select name="toId" required disabled={locked} value={toId} onChange={e => setToId(e.target.value)}>
          <option value="">{L('選擇代理人', 'Select a delegate')}</option>
          {candidates.map(p => (
            <option key={p.participantId} value={p.participantId}>
              {p.name}
              {p.role ? `（${p.role}）` : ''}
            </option>
          ))}
        </select>
        <span className="field-hint">{L('AI 不能當代理人', 'AI cannot be a delegate')}</span>
      </label>
      <div className="row">
        <label style={{ flex: 1 }}>
          {L('開始時間', 'Start time')}
          <input
            type="datetime-local"
            name="from"
            readOnly={locked}
            value={from}
            onChange={e => setFrom(e.target.value)}
          />
        </label>
        <label style={{ flex: 1 }}>
          {L('結束時間（必填）', 'End time (required)')}
          <input
            type="datetime-local"
            name="until"
            required
            value={until}
            onChange={e => setUntil(e.target.value)}
          />
        </label>
      </div>
      <div className="row">
        {presets.map(([kind, label]) => (
          <button
            key={kind}
            type="button"
            className="btn small"
            data-del-preset={kind}
            disabled={presetEnd(kind).past}
            onClick={() => setUntil(toLocal(presetEnd(kind).end.toISOString()))}
          >
            {label}
          </button>
        ))}
      </div>
      <label>
        {L('哪些專案', 'Projects')}
        <select name="project" disabled={locked} value={project} onChange={e => setProject(e.target.value)}>
          <option value="">{L('我所有的專案', 'All my projects')}</option>
          {(data.projects ?? []).map(id => (
            <option key={id} value={id}>
              {props.projName(id)}
            </option>
          ))}
        </select>
      </label>
      <fieldset className="del-scopes">
        <legend>{L('代哪些同意', 'Approval scope')}</legend>
        {Object.entries(scopeLabels()).map(([value, label]) => (
          <label key={value}>
            <input
              type="radio"
              name="scope"
              value={value}
              disabled={locked}
              checked={scope === value}
              onChange={() => setScope(value)}
            />{' '}
            {label}
          </label>
        ))}
      </fieldset>
      <p className="muted small">
        {L(
          '儲存會通知代理人。期間不能重疊。',
          'The delegate is notified on save. Delegation periods cannot overlap.',
        )}
      </p>
      <div className="row">
        <button type="submit" className="btn small primary">
          {L('儲存代理', 'Save delegation')}
        </button>
        {draft && (
          <button type="button" className="btn small" data-del-cancel-edit="" onClick={props.onCancel}>
            {L('取消修改', 'Cancel edit')}
          </button>
        )}
      </div>
    </form>
  );
}
