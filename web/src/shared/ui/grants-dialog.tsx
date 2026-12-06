// 長期授權（舊版 openGrants）：勾可以不用每次問的事與期限，存完問要不要通知那隻 AI
import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { api } from '../api/api';
import { L, t } from '../i18n';
import { confirmDialog } from './confirm';
import { Modal } from './modal';
import { Select } from './select';
import { toast } from './toast';
import { quarterEnd, taipeiDate } from './grant-dates';

interface Grants {
  items: { key: string }[];
  until: string | null;
  choices: { key: string; label: string; note?: string }[];
  alwaysAsk: string;
  never: string;
}
interface Props {
  ai: { participantId: string; name: string; projects?: string[] };
  /** 我看得到的專案：通知訊息只在剛好一個時指定它 */
  visibleProjects: string[];
  onClose: () => void;
  onSaved: () => unknown;
}

async function askNotify(ai: Props['ai'], visible: string[]) {
  const text = '[通知] 你的長期授權已更新，請重新讀 GET /api/me（grants）。';
  const ok = await confirmDialog({
    title: t('要不要通知相關 AI？'),
    confirmText: t('通知'),
    cancelText: t('不用'),
    message: L(
      `已接入的 AI 不會自動知道這次的修改。要發一則訊息給 ${ai.name} 嗎？內容：${text}`,
      `Connected AIs don't learn about this change by themselves. Send ${ai.name} a message? Text: ${text}`,
    ),
  });
  if (!ok) return;
  const mine = (ai.projects ?? []).filter(p => visible.includes(p));
  try {
    await api('/api/messages', {
      method: 'POST',
      body: {
        text,
        recipientIds: [ai.participantId],
        project: mine.length === 1 ? mine[0] : 'all',
        requestId: crypto.randomUUID(),
      },
    });
    toast(L(`已通知 ${ai.name}`, `Notified ${ai.name}`));
  } catch (e) {
    toast(L('沒有通知成功：', 'Not notified: ') + (e as Error).message);
  }
}

function Form({ data, ai, visibleProjects, onClose, onSaved }: Props & { data: Grants }) {
  const current = data.items.map(i => i.key);
  const [checked, setChecked] = useState(current);
  const [until, setUntil] = useState(current.length && !data.until ? 'none' : 'quarter');
  const [error, setError] = useState('');
  const [now] = useState(() => Date.now());
  const q = taipeiDate(quarterEnd(now));
  const month = taipeiDate(now + 30 * 86_400_000);
  const was = data.until
    ? L(`到 ${taipeiDate(Date.parse(data.until))}`, `until ${taipeiDate(Date.parse(data.until))}`)
    : t('不限期');

  async function save(event: FormEvent) {
    event.preventDefault();
    try {
      await api(`/api/my-ais/${encodeURIComponent(ai.participantId)}/grants`, {
        method: 'PUT',
        body: { items: checked, until },
      });
    } catch (e) {
      return setError((e as Error).message);
    }
    onClose();
    toast(t('已儲存長期授權'));
    await onSaved();
    await askNotify(ai, visibleProjects);
  }

  return (
    <form id="gr-form" className="stack" onSubmit={e => void save(e)}>
      <p className="muted small">
        {t('勾了的事，AI 不用每次在本機問你；沒勾的照舊先問。只有你（所屬人類）能改。')}
      </p>
      <fieldset className="gr-items">
        <legend className="field-label">{t('可以長期授權的事')}</legend>
        {data.choices.map(c => (
          <label key={c.key} className="gr-ck">
            <input
              type="checkbox"
              name="items"
              value={c.key}
              checked={checked.includes(c.key)}
              onChange={e =>
                setChecked(e.target.checked ? [...checked, c.key] : checked.filter(k => k !== c.key))
              }
            />
            <span>
              {t(c.label)}
              {c.note && <small>{t(c.note)}</small>}
            </span>
          </label>
        ))}
      </fieldset>
      <label className="field">
        {t('有效到')}
        <Select
          label={t('有效到')}
          value={until}
          options={[
            { value: 'quarter', label: L(`本季底（${q}）`, `End of quarter (${q})`), keep: true },
            { value: '30d', label: L(`30 天（到 ${month}）`, `30 days (until ${month})`), keep: true },
            { value: 'none', label: '不限' },
          ]}
          onChange={setUntil}
        />
        <span className="field-hint">
          {L(
            `到期自動失效，AI 回到每次都問。${current.length ? `目前：${was}` : ''}`,
            `Expires automatically, and the AI goes back to asking every time. ${current.length ? `Now: ${was}` : ''}`,
          )}
        </span>
      </label>
      <div className="warn-box small gr-never">
        {L(`固定每次都問：${data.alwaysAsk}。`, `Always ask: ${data.alwaysAsk}.`)}
        <br />
        {L(`不能長期授權：${data.never}。`, `Never granted: ${data.never}.`)}
      </div>
      <p className="error" role="alert">
        {error}
      </p>
    </form>
  );
}

export function GrantsDialog(props: Props) {
  const id = props.ai.participantId;
  const { data, error } = useQuery({
    queryKey: ['ai-grants', id] as const,
    queryFn: () => api<Grants>(`/api/my-ais/${encodeURIComponent(id)}/grants`),
    gcTime: 0,
  });
  return (
    <Modal
      title={`${t('長期授權')} · ${props.ai.name}`}
      size="narrow"
      onClose={props.onClose}
      foot={
        <>
          <button className="btn" type="button" onClick={props.onClose}>
            {t('取消')}
          </button>
          <button className="btn primary" type="submit" form="gr-form" disabled={!data}>
            {t('儲存')}
          </button>
        </>
      }
    >
      {error && <p className="error">{error.message}</p>}
      {!data && !error && <p className="muted small">{t('載入中…')}</p>}
      {data && <Form {...props} data={data} />}
    </Modal>
  );
}
