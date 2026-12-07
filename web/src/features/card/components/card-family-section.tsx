// 卡片抽屜內的母子卡區塊與選母卡／加入子卡彈窗
import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../../shared/api/api';
import { keys } from '../../../shared/api/keys';
import { NOTE_TYPE, useCardsCache, type Card } from '../../../shared/cards';
import { L, t } from '../../../shared/i18n';
import { SearchInput } from '../../../shared/ui/search-input';
import { Modal } from '../../../shared/ui/modal';
import { toast } from '../../../shared/ui/toast';
import { cardDisplayStatus } from '../logic';
import { useCardAction, useCreateCard, usePatchCard } from '../queries';
import type { CardDetail } from '../types';

type ParentOptions = NonNullable<NonNullable<CardDetail['workflow']>['flowV2']>['state'] extends infer S
  ? S extends { parentOptions?: infer P }
    ? P
    : never
  : never;

export function CardFamilySection({
  card,
  canEdit,
  promptOpen = false,
  onOpenPrompt,
  onClosePrompt,
  onSelectCard,
  onOpenNewSubCard,
}: {
  card: CardDetail;
  canEdit: boolean;
  promptOpen?: boolean;
  onOpenPrompt?: () => void;
  onClosePrompt?: () => void;
  onSelectCard?: (cardId: string) => void;
  onOpenNewSubCard: () => void;
}) {
  const { data: cache } = useCardsCache();
  const patchCard = usePatchCard();
  const [pickerMode, setPickerMode] = useState<'parent' | 'child' | null>(null);

  const children = useMemo(() => {
    const byId = new Map<string, Card>();
    for (const ch of card.children ?? []) {
      byId.set(ch.cardId, ch as unknown as Card);
    }
    for (const c of Object.values(cache?.byId ?? {})) {
      if ((c.parentId ?? c.parent?.cardId) === card.cardId && !byId.has(c.cardId)) {
        byId.set(c.cardId, c);
      }
    }
    return [...byId.values()];
  }, [cache?.byId, card.cardId, card.children]);

  const parentCard = card.parent ?? (card.parentId ? { cardId: card.parentId } : null);
  const parentId = parentCard?.cardId ?? null;
  const pickParentPrompt = !!(card.workflow?.flowV2?.state?.pickParent || card.flow?.pickParent);
  const parentOptions = card.workflow?.flowV2?.state?.parentOptions ?? card.flow?.parentOptions;

  const activeMode: 'parent' | 'child' | 'prompt' | null =
    pickerMode ?? (promptOpen && canEdit && !parentId && pickParentPrompt ? 'prompt' : null);

  if (card.type === NOTE_TYPE || card.type === '決策') return null;

  const open = !['已完成', '已封存', '已取消'].includes(card.status);
  const doneCount = card.doneChildCount ?? children.filter(c => c.status === '已完成').length;
  const totalCount = Math.max(card.childCount ?? 0, children.length);

  async function clearParent() {
    await patchCard.mutateAsync({
      cardId: card.cardId,
      body: { parent: null, version: card.version },
    });
    toast(L('已移除母卡', 'Parent removed'));
  }

  // 沒有子卡也沒有母卡：先收成一行小字，點了才展開
  const fold = totalCount === 0 && !card.parentId;
  const familySection = (
    <section className="card-family" data-card-family="" data-testid="card-family-section">
      <header>
        <strong>{L(`子卡 ${totalCount} 張`, `Sub-cards ${totalCount}`)}</strong>
        <span className="muted">{L(`已完成 ${doneCount}`, `Done ${doneCount}`)}</span>
        {totalCount > 0 && (
          <progress value={doneCount} max={totalCount} aria-label={L('子卡完成進度', 'Sub-card progress')} />
        )}
        {canEdit && open && (
          <div className="family-actions">
            <button
              type="button"
              className="btn small"
              data-testid="card-add-existing-child"
              onClick={() => setPickerMode('child')}
            >
              {L('＋加現有卡…', '+ Add existing…')}
            </button>
            <button
              type="button"
              className="btn small"
              data-testid="card-add-new-child"
              onClick={onOpenNewSubCard}
            >
              {L('＋開新子卡', '+ New sub-card')}
            </button>
          </div>
        )}
      </header>

      {children.length > 0 && (
        <ul>
          {children.map(ch => (
            <li key={ch.cardId}>
              <div
                className={`family-row${['已完成', '已封存', '已取消'].includes(ch.status) ? ' is-done' : ''}`}
              >
                <button type="button" className="link" onClick={() => onSelectCard?.(ch.cardId)}>
                  {ch.cardId} {ch.title}
                </button>
                <span>
                  {cardDisplayStatus(ch)}
                  {!parentId && ['已完成', '已封存'].includes(ch.status) && (
                    <span className="muted small" data-mounted-on>
                      {' · '}
                      {L(`掛在 ${mountedName(card.title)}`, `On ${mountedName(card.title)}`)}
                    </span>
                  )}
                </span>
                <span data-nt>{ch.owner?.name || ''}</span>
              </div>
            </li>
          ))}
        </ul>
      )}

      {!parentId && canEdit && open && !pickParentPrompt && (
        <p className="muted small">
          {L('沒有母卡', 'No parent')}{' '}
          <button
            type="button"
            className="btn small"
            data-testid="card-set-parent"
            onClick={() => setPickerMode('parent')}
          >
            {L('設母卡…', 'Set parent…')}
          </button>
        </p>
      )}

      {activeMode && (
        <ChooseFamilyModal
          card={card}
          mode={activeMode}
          parentOptions={activeMode === 'prompt' ? parentOptions : undefined}
          candidates={Object.values(cache?.byId ?? {})}
          onClose={() => {
            setPickerMode(null);
            onClosePrompt?.();
          }}
        />
      )}
    </section>
  );

  return (
    <>
      {parentCard && (
        <section className="family-parent" data-card-parent="">
          <div>
            ↑ {L('母卡', 'Parent')}{' '}
            <button type="button" className="link" onClick={() => onSelectCard?.(parentCard.cardId)}>
              <b>{parentCard.cardId}</b>
              {parentCard.title ? ` ${parentCard.title}` : ''}
            </button>
          </div>
          {canEdit && (
            <div className="family-actions">
              {open && (
                <button
                  type="button"
                  className="btn small"
                  data-testid="card-set-parent"
                  onClick={() => setPickerMode('parent')}
                >
                  {L('換母卡…', 'Change parent…')}
                </button>
              )}
              <button
                type="button"
                className="btn small"
                disabled={patchCard.isPending}
                onClick={() => void clearParent()}
              >
                {L('移出', 'Remove')}
              </button>
            </div>
          )}
        </section>
      )}

      {pickParentPrompt && !parentId && canEdit && (
        <p className="family-prompt" data-testid="family-pick-parent-prompt">
          {L('流程已走完，請選母卡。', 'Workflow complete. Pick a parent card.')}{' '}
          <button
            type="button"
            className="btn small primary"
            data-testid="card-pick-parent-prompt-btn"
            onClick={() => onOpenPrompt?.()}
          >
            {L('選母卡…', 'Pick a parent…')}
          </button>
        </p>
      )}

      {fold ? (
        <details className="family-fold">
          <summary className="muted small">{L('子卡 0 張 · 沒有母卡', 'Sub-cards 0 · No parent')}</summary>
          {familySection}
        </details>
      ) : (
        familySection
      )}
    </>
  );
}

/** 子卡列尾端的「掛在 v1.0.10」：從母卡標題取版本號，取不到就用整個標題 */
function mountedName(title: string) {
  return /v?\d+(?:\.\d+)+/i.exec(title)?.[0] ?? title;
}

export function ChooseFamilyModal({
  card,
  mode,
  parentOptions,
  candidates,
  onClose,
}: {
  card: CardDetail;
  mode: 'parent' | 'child' | 'prompt';
  parentOptions?: ParentOptions;
  candidates: Card[];
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const patchCard = usePatchCard();
  const createCard = useCreateCard();
  const cardAction = useCardAction();
  const [query, setQuery] = useState('');
  const [creatingNew, setCreatingNew] = useState(false);
  const [newTitle, setNewTitle] = useState(() =>
    (parentOptions?.title || '').replaceAll('{來源卡標題}', card.title || ''),
  );

  const isParentPick = mode !== 'child';
  const serverCandidates = useQuery({
    queryKey: [...keys.cards(), 'family-modal-choices', card.project, parentOptions?.flowId ?? ''] as const,
    queryFn: async () => {
      const params = new URLSearchParams({ project: card.project, status: 'open', limit: '200' });
      if (parentOptions?.flowId) params.set('flowId', parentOptions.flowId);
      const res = await api<{ items: Card[] }>(`/api/cards?${params}`);
      return res.items;
    },
    enabled: isParentPick,
    gcTime: 0,
  });

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const source = isParentPick ? (serverCandidates.data ?? candidates) : candidates;
    const blocked = new Set((card.descendants ?? []).map(d => d.cardId));
    return source
      .filter(
        c =>
          c.cardId !== card.cardId &&
          !blocked.has(c.cardId) &&
          c.project === card.project &&
          c.type !== NOTE_TYPE &&
          c.type !== '決策' &&
          !['已完成', '已封存', '已取消'].includes(c.status) &&
          // 流程走完選母卡：只列同專案還沒結案的部署母卡，已經掛在別張底下的子卡不列
          (mode !== 'prompt' || (!c.parentId && !c.parent)) &&
          (!parentOptions?.titleIncludes ||
            c.title.toLowerCase().includes(parentOptions.titleIncludes.toLowerCase())) &&
          (!parentOptions?.type || c.type === parentOptions.type) &&
          (!q || c.cardId.toLowerCase().includes(q) || c.title.toLowerCase().includes(q)),
      )
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
      .slice(0, 30);
  }, [
    candidates,
    card.cardId,
    card.descendants,
    card.project,
    isParentPick,
    mode,
    parentOptions,
    query,
    serverCandidates.data,
  ]);

  const busy = patchCard.isPending || createCard.isPending || cardAction.isPending;

  async function pick(target: Card) {
    if (isParentPick) {
      await patchCard.mutateAsync({
        cardId: card.cardId,
        body: { parent: target.cardId, version: card.version },
      });
      await qc.invalidateQueries({ queryKey: keys.notifications() });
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

  async function createAndAttachParent() {
    const title = newTitle.trim();
    if (!title) return;
    const created = await createCard.mutateAsync({
      title,
      project: card.project,
      type: parentOptions?.type || '工作',
      ...(parentOptions?.flowId ? { flowId: parentOptions.flowId } : {}),
      requestId: 'web_parent_' + (crypto.randomUUID?.() || Date.now()),
    });
    await patchCard.mutateAsync({
      cardId: card.cardId,
      body: { parent: created.cardId, version: card.version },
    });
    await qc.invalidateQueries({ queryKey: keys.notifications() });
    toast(L(`已設母卡 ${created.cardId}`, `Parent set to ${created.cardId}`));
    onClose();
  }

  async function holdWithoutParent() {
    await cardAction.mutateAsync({ cardId: card.cardId, path: 'parent-prompt' });
    await qc.invalidateQueries({ queryKey: keys.notifications() });
    onClose();
  }

  return (
    <Modal
      title={
        mode === 'child' ? L('加入現有子卡', 'Add existing sub-card') : L('選母卡', 'Pick a parent card')
      }
      size="form"
      onClose={onClose}
      foot={
        <>
          {mode === 'prompt' && (
            <button
              type="button"
              className="btn"
              data-testid="family-pick-hold"
              disabled={busy}
              onClick={() => void holdWithoutParent()}
            >
              {L('這張先不上線（先放著）', 'Hold this card (no parent yet)')}
            </button>
          )}
          <button type="button" className="btn" onClick={onClose}>
            {mode === 'prompt' ? L('稍後', 'Not now') : t('關閉')}
          </button>
        </>
      }
    >
      <div className="stack" data-testid="choose-family-modal">
        <SearchInput
          placeholder={L('搜尋卡號或標題…', 'Search card ID or title…')}
          value={query}
          onValue={setQuery}
        />
        {filtered.length === 0 ? (
          <p className="muted small">
            {isParentPick && !query.trim()
              ? L(
                  '現在沒有開著的母卡，可直接開一張新的。',
                  'No open parent cards right now — create a new one below.',
                )
              : L('沒有符合的卡片', 'No matching cards')}
          </p>
        ) : (
          <ul className="stack">
            {filtered.map(item => (
              <li key={item.cardId} className="ctpl-row">
                <div className="ctpl-row-main">
                  <b>{item.cardId}</b> · <span>{item.title}</span>
                  {mode === 'prompt' && (
                    <span className="muted small" data-parent-meta>
                      {' '}
                      {cardDisplayStatus(item)} ·{' '}
                      {L(`已掛 ${item.childCount ?? 0} 張`, `${item.childCount ?? 0} attached`)}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  className="btn small primary"
                  disabled={busy}
                  onClick={() => void pick(item)}
                >
                  {L('選擇', 'Select')}
                </button>
              </li>
            ))}
          </ul>
        )}
        {isParentPick && (
          <div className="stack">
            <label className="family-option">
              <input type="checkbox" checked={creatingNew} onChange={e => setCreatingNew(e.target.checked)} />
              <span>{L('＋開新母卡…', '+ New parent card…')}</span>
            </label>
            {creatingNew && (
              <div className="row">
                <input
                  type="text"
                  className="grow"
                  maxLength={100}
                  value={newTitle}
                  placeholder={L('新母卡標題', 'New parent title')}
                  onChange={e => setNewTitle(e.target.value)}
                />
                <button
                  type="button"
                  className="btn small primary"
                  disabled={busy || !newTitle.trim()}
                  data-testid="family-create-parent-btn"
                  onClick={() => void createAndAttachParent()}
                >
                  {L('開新母卡並掛上', 'Create & attach')}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
