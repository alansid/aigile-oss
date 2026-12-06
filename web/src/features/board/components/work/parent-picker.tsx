// 批次「加到母卡…」：找卡號或標題、最近用過的母卡、順手開一張新母卡（舊版 chooseFamily）
import { useEffect, useState, type FormEvent } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '../../../../shared/api/api';
import { keys } from '../../../../shared/api/keys';
import { NOTE_TYPE, type Card } from '../../../../shared/cards';
import { L } from '../../../../shared/i18n';
import { Modal } from '../../../../shared/ui/modal';
import { useBoardWrites } from '../../work/writes';
import { FamilyBadge } from './card-bits';
import { SearchInput } from '../../../../shared/ui/search-input';

const CLOSED = ['已完成', '已封存', '已取消'];
const NEW = '_new';

interface Props {
  project: string;
  /** 要放進母卡的卡 */
  cards: Card[];
  onClose: () => void;
}

/** 打字停 180ms 才查 */
function useDebounced(value: string) {
  const [late, setLate] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setLate(value), 180);
    return () => clearTimeout(timer);
  }, [value]);
  return late;
}

function useChoices(project: string, ids: string[], query: string) {
  const q = useDebounced(query.trim());
  const params = new URLSearchParams({ project, status: 'open', limit: '200' });
  if (q.length > 1 && !/^\d+$/.test(q)) params.set('q', q);
  return useQuery({
    queryKey: [...keys.cards(), 'parent-choices', String(params), q, ids],
    queryFn: async () => {
      const [{ items }, related] = await Promise.all([
        api<{ items: Card[] }>(`/api/cards?${params}`),
        // 不能放進自己的下層
        Promise.all(
          ids.map(async id => {
            const card = await api<{ descendants?: { cardId: string }[] }>(
              `/api/cards/${encodeURIComponent(id)}`,
            );
            return card.descendants ?? [];
          }),
        ),
      ]);
      const unavailable = new Set([...ids, ...related.flat().map(c => c.cardId)]);
      return items
        .filter(
          c =>
            c.type !== '決策' &&
            c.type !== NOTE_TYPE &&
            !CLOSED.includes(c.status) &&
            !unavailable.has(c.cardId) &&
            (!q || `${c.cardId} ${c.title}`.toLowerCase().includes(q.toLowerCase())),
        )
        .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    },
    placeholderData: keepPreviousData,
    gcTime: 0,
  });
}

export function ParentPicker({ project, cards, onClose }: Props) {
  const writes = useBoardWrites();
  const [query, setQuery] = useState('');
  const [pick, setPick] = useState('');
  const [title, setTitle] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const choices = useChoices(
    project,
    cards.map(c => c.cardId),
    query,
  );

  async function createParent() {
    const name = title.trim();
    if (!name) throw new Error(L('請填母卡標題', 'Enter a parent title'));
    const created = await api<Card>('/api/cards', {
      method: 'POST',
      body: {
        title: name,
        project,
        type: '工作',
        requestId: 'web_parent_' + (crypto.randomUUID?.() || Date.now()),
      },
    });
    setPick(created.cardId); // 建好了：放進去失敗重送時不再開第二張
    return created.cardId;
  }
  async function send(e: FormEvent) {
    e.preventDefault();
    if (!pick) {
      setError(L('請先選卡片', 'Choose a card first'));
      return;
    }
    setBusy(true);
    try {
      const parent = pick === NEW ? await createParent() : pick;
      const changed = await writes.setParent(
        cards.map(c => ({ id: c.cardId })),
        parent,
      );
      onClose();
      writes.showParentResult(changed);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <Modal
      title={L('選母卡', 'Pick a parent card')}
      size="narrow"
      onClose={onClose}
      foot={
        <>
          <button type="button" className="btn" data-close onClick={onClose}>
            {L('取消', 'Cancel')}
          </button>
          <button type="submit" form="family-pick-form" className="btn primary" disabled={busy}>
            {L('確認', 'Confirm')}
          </button>
        </>
      }
    >
      <form className="stack" id="family-pick-form" onSubmit={send}>
        <label className="field">
          <span>{L('找卡號或標題', 'Find by card number or title')}</span>
          <SearchInput name="q" maxLength={50} autoComplete="off" value={query} onValue={setQuery} />
        </label>
        <p className="muted small">
          {L('不能把卡放進自己或自己的下層。', 'A card cannot be placed under itself or its descendants.')}
        </p>
        <Choices
          items={choices.data}
          busy={choices.isFetching}
          pick={pick}
          onPick={setPick}
          hasQuery={!!query.trim()}
        />
        <label className="family-option">
          <input type="radio" name="ids" value={NEW} checked={pick === NEW} onChange={() => setPick(NEW)} />
          <span>{L('＋開新母卡…', '+ New parent card…')}</span>
        </label>
        {pick === NEW && (
          <label className="field" data-family-new-title>
            <span>{L('新母卡標題', 'New parent title')}</span>
            <input
              name="title"
              maxLength={100}
              required
              value={title}
              onChange={e => setTitle(e.target.value)}
            />
          </label>
        )}
        <p className="error" role="alert">
          {error || choices.error?.message}
        </p>
      </form>
    </Modal>
  );
}

interface ChoicesProps {
  items: Card[] | undefined;
  busy: boolean;
  pick: string;
  onPick: (id: string) => void;
  hasQuery?: boolean;
}

function Choices({ items, busy, pick, onPick, hasQuery }: ChoicesProps) {
  const option = (c: Card) => (
    <label className="family-option" key={c.cardId}>
      <input
        type="radio"
        name="ids"
        value={c.cardId}
        checked={pick === c.cardId}
        onChange={() => onPick(c.cardId)}
      />
      <span>
        <b>{c.cardId}</b> <span>{c.title}</span> <FamilyBadge card={c} />
      </span>
    </label>
  );
  return (
    <div className="family-picker" data-family-picks aria-live="polite" aria-busy={busy || undefined}>
      {items?.map(option)}
      {items && !items.length && (
        <p className="muted">
          {!hasQuery
            ? L(
                '現在沒有開著的母卡，可直接開一張新的。',
                'No open parent cards right now — create a new one below.',
              )
            : L('沒有符合的卡', 'No matching cards')}
        </p>
      )}
    </div>
  );
}
