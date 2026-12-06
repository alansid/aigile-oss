// 卡片抽屜內的母子卡區塊與 chooseFamily／chooseCollectionCards 挑選彈窗
import { useMemo, useState } from 'react';
import { NOTE_TYPE, useCardsCache, type Card } from '../../../shared/cards';
import { L, t } from '../../../shared/i18n';
import { Modal } from '../../../shared/ui/modal';
import { toast } from '../../../shared/ui/toast';
import { cardDisplayStatus } from '../logic';
import { useCardAction, usePatchCard } from '../queries';
import type { CardDetail } from '../types';
import { SearchInput } from '../../../shared/ui/search-input';

export function CardFamilySection({
  card,
  canEdit,
  onSelectCard,
  onOpenNewSubCard,
}: {
  card: CardDetail;
  canEdit: boolean;
  onSelectCard?: (cardId: string) => void;
  onOpenNewSubCard: () => void;
}) {
  const { data: cache } = useCardsCache();
  const patchCard = usePatchCard();
  const [pickerMode, setPickerMode] = useState<'parent' | 'child' | null>(null);

  const children = useMemo(() => {
    const all = Object.values(cache?.byId ?? {});
    return all.filter(c => c.parentId === card.cardId);
  }, [cache?.byId, card.cardId]);

  if (card.type === NOTE_TYPE) return null;

  const doneCount = card.doneChildCount ?? children.filter(c => c.status === '已完成').length;
  const totalCount = Math.max(card.childCount ?? 0, children.length);

  async function clearParent() {
    await patchCard.mutateAsync({
      cardId: card.cardId,
      body: { parent: null, version: card.version },
    });
    toast(L('已移除母卡', 'Parent removed'));
  }

  return (
    <section className="dfamily" data-testid="card-family-section">
      <div className="dfamily-head row">
        <span>
          <b>{L(`子卡 ${totalCount} 張`, `${totalCount} sub-cards`)}</b>{' '}
          <span className="muted small">{L(`已完成 ${doneCount}`, `${doneCount} done`)}</span>
        </span>
        {canEdit && (
          <div className="row">
            <button
              type="button"
              className="btn small"
              data-testid="card-add-existing-child"
              onClick={() => setPickerMode('child')}
            >
              {L('＋ 加現有卡…', '+ Add existing…')}
            </button>
            <button
              type="button"
              className="btn small"
              data-testid="card-add-new-child"
              onClick={onOpenNewSubCard}
            >
              {L('＋ 開新子卡', '+ New sub-card')}
            </button>
          </div>
        )}
      </div>

      {children.length > 0 && (
        <ul className="dfamily-list">
          {children.map(ch => (
            <li key={ch.cardId} className="row">
              <button type="button" className="link small" onClick={() => onSelectCard?.(ch.cardId)}>
                {ch.cardId} · {ch.title}
              </button>
              <span className="cst" data-st={ch.status}>
                {cardDisplayStatus(ch)}
              </span>
            </li>
          ))}
        </ul>
      )}

      <div className="dfamily-parent row small">
        {card.parentId ? (
          <>
            <span className="muted">{L('母卡：', 'Parent: ')}</span>
            <button type="button" className="link small" onClick={() => onSelectCard?.(card.parentId!)}>
              {card.parentId}
            </button>
            {canEdit && (
              <button
                type="button"
                className="btn small"
                disabled={patchCard.isPending}
                onClick={() => void clearParent()}
              >
                {L('移除母卡', 'Remove')}
              </button>
            )}
          </>
        ) : (
          <>
            <span className="muted">{L('沒有母卡', 'No parent')}</span>
            {canEdit && (
              <button
                type="button"
                className="btn small"
                data-testid="card-set-parent"
                onClick={() => setPickerMode('parent')}
              >
                {L('設母卡…', 'Set parent…')}
              </button>
            )}
          </>
        )}
      </div>

      {pickerMode && (
        <ChooseFamilyModal
          card={card}
          mode={pickerMode}
          candidates={Object.values(cache?.byId ?? {})}
          onClose={() => setPickerMode(null)}
        />
      )}
    </section>
  );
}

export function ChooseFamilyModal({
  card,
  mode,
  candidates,
  onClose,
}: {
  card: CardDetail;
  mode: 'parent' | 'child';
  candidates: Card[];
  onClose: () => void;
}) {
  const patchCard = usePatchCard();
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return candidates
      .filter(
        c =>
          c.cardId !== card.cardId &&
          c.project === card.project &&
          c.type !== NOTE_TYPE &&
          c.status !== '已封存' &&
          (!q || c.cardId.toLowerCase().includes(q) || c.title.toLowerCase().includes(q)),
      )
      .slice(0, 30);
  }, [candidates, card.cardId, card.project, query]);

  async function pick(target: Card) {
    if (mode === 'parent') {
      await patchCard.mutateAsync({
        cardId: card.cardId,
        body: { parent: target.cardId, version: card.version },
      });
      toast(L(`已設母卡 ${target.cardId}`, `Parent set to ${target.cardId}`));
    } else {
      await patchCard.mutateAsync({
        cardId: target.cardId,
        body: { parent: card.cardId, version: target.version },
      });
      toast(L(`已將 ${target.cardId} 加入子卡`, `Added ${target.cardId} as sub-card`));
    }
    onClose();
  }

  return (
    <Modal
      title={
        mode === 'parent' ? L('選擇母卡', 'Choose parent card') : L('加入現有子卡', 'Add existing sub-card')
      }
      size="form"
      onClose={onClose}
      foot={
        <button type="button" className="btn" onClick={onClose}>
          {t('關閉')}
        </button>
      }
    >
      <div className="stack" data-testid="choose-family-modal">
        <SearchInput
          placeholder={L('搜尋卡號或標題…', 'Search card ID or title…')}
          value={query}
          onValue={setQuery}
        />
        {filtered.length === 0 ? (
          <p className="muted small">{L('沒有符合的卡片', 'No matching cards')}</p>
        ) : (
          <ul className="stack">
            {filtered.map(item => (
              <li key={item.cardId} className="ctpl-row">
                <div className="ctpl-row-main">
                  <b>{item.cardId}</b> · <span>{item.title}</span>
                </div>
                <button
                  type="button"
                  className="btn small primary"
                  disabled={patchCard.isPending}
                  onClick={() => void pick(item)}
                >
                  {L('選擇', 'Select')}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}

export function ChooseCollectionCardsModal({
  card,
  candidates,
  selectedIds,
  onClose,
}: {
  card: CardDetail;
  candidates: Card[];
  selectedIds: string[];
  onClose: () => void;
}) {
  const action = useCardAction();
  const [picked, setPicked] = useState<string[]>(selectedIds);
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return candidates
      .filter(
        c =>
          c.cardId !== card.cardId &&
          c.project === card.project &&
          c.status !== '已封存' &&
          (!q || c.cardId.toLowerCase().includes(q) || c.title.toLowerCase().includes(q)),
      )
      .slice(0, 50);
  }, [candidates, card.cardId, card.project, query]);

  function toggle(id: string) {
    setPicked(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  }

  async function save() {
    await action.mutateAsync({
      cardId: card.cardId,
      path: 'collection',
      body: { cardIds: picked },
    });
    toast(L('已更新收集卡清單', 'Collection updated'));
    onClose();
  }

  return (
    <Modal
      title={L('選擇收集卡項目', 'Choose collection cards')}
      size="form"
      onClose={onClose}
      foot={
        <>
          <button type="button" className="btn" onClick={onClose}>
            {t('取消')}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={action.isPending}
            onClick={() => void save()}
          >
            {t('儲存')} ({picked.length})
          </button>
        </>
      }
    >
      <div className="stack" data-testid="choose-collection-modal">
        <SearchInput
          placeholder={L('搜尋卡號或標題…', 'Search card ID or title…')}
          value={query}
          onValue={setQuery}
        />
        <div className="stack">
          {filtered.map(item => (
            <label key={item.cardId} className="chk small">
              <input
                type="checkbox"
                checked={picked.includes(item.cardId)}
                onChange={() => toggle(item.cardId)}
              />{' '}
              <b>{item.cardId}</b> · {item.title}
            </label>
          ))}
        </div>
      </div>
    </Modal>
  );
}
