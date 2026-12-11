import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../../shared/api/api';
import { keys } from '../../../shared/api/keys';
import { L } from '../../../shared/i18n';
import { statusName } from '../../board/work/context';
import { toast } from '../../../shared/ui/toast';
import type { CardDetail, ReleaseCardRef } from '../types';
import './card-release-section.css';

type ReleaseChange = { releaseCardId: string | null } | { isRelease: boolean };

export function CardReleaseSection({
  card,
  canEdit,
  onSelectCard,
}: {
  card: CardDetail;
  canEdit: boolean;
  onSelectCard?: (cardId: string) => void;
}) {
  if (card.isRelease === undefined || !['工作', '阻塞'].includes(card.type)) return null;
  return <CardReleaseControls key={card.cardId} card={card} canEdit={canEdit} onSelectCard={onSelectCard} />;
}

function CardReleaseControls({
  card,
  canEdit,
  onSelectCard,
}: {
  card: CardDetail;
  canEdit: boolean;
  onSelectCard?: (cardId: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [confirmGroup, setConfirmGroup] = useState(false);
  const [search, setSearch] = useState('');
  const client = useQueryClient();
  const endpoint = `/api/cards/${encodeURIComponent(card.cardId)}`;
  const options = useQuery({
    queryKey: ['release-options', card.project, card.cardId],
    queryFn: () => api<{ items: ReleaseCardRef[] }>(`${endpoint}/release-options`),
    enabled: editing,
  });
  const candidates = useQuery({
    queryKey: ['release-candidates', card.project, card.cardId, search.trim()],
    queryFn: () => {
      const params = new URLSearchParams({
        project: card.project,
        q: search.trim(),
        include: 'archived',
        limit: '20',
      });
      return api<{ items: CardDetail[] }>(`/api/cards?${params}`);
    },
    enabled: adding && search.trim().length >= 2,
  });
  const mutation = useMutation({
    mutationFn: ({ target = card, body }: { target?: CardDetail; body: ReleaseChange }) =>
      api(`/api/cards/${encodeURIComponent(target.cardId)}/release`, {
        method: 'PUT',
        body: { ...body, version: target.version },
      }),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: keys.cardDetail('').slice(0, -1) }),
        client.invalidateQueries({ queryKey: ['release-options', card.project] }),
        client.invalidateQueries({ queryKey: ['release-candidates', card.project] }),
        client.invalidateQueries({ queryKey: ['project-timeline', card.project] }),
      ]);
      setEditing(false);
      setAdding(false);
      setSearch('');
    },
    onError: error => toast(error.message),
  });
  const scheduleGroup = useMutation({
    mutationFn: () =>
      api<{ updated: number }>(`${endpoint}/release-group`, {
        method: 'POST',
        body: { version: card.version },
      }),
    onSuccess: async ({ updated }) => {
      await Promise.all([
        client.invalidateQueries({ queryKey: keys.cardDetail('').slice(0, -1) }),
        client.invalidateQueries({ queryKey: ['project-timeline', card.project] }),
      ]);
      setConfirmGroup(false);
      toast(L(`已更新 ${updated} 張子卡的上線版本`, `Updated the target release for ${updated} sub-cards`));
    },
    onError: error => toast(error.message),
  });
  const content = card.releaseContents;
  const groups = new Map<string, NonNullable<typeof content>['cards']>();
  for (const member of content?.cards ?? []) {
    const groupId = member.parent?.cardId ?? '';
    const group = groups.get(groupId) ?? [];
    group.push(member);
    groups.set(groupId, group);
  }
  const linked = new Set(content?.cards.map(member => member.cardId));
  const visibleCandidates = candidates.data?.items.filter(
    candidate =>
      candidate.cardId !== card.cardId &&
      !linked.has(candidate.cardId) &&
      !candidate.isRelease &&
      ['工作', '阻塞'].includes(candidate.type),
  );
  const canMark =
    canEdit &&
    (card.isRelease ||
      (!card.release &&
        /^v?(\d+\.\d+\.\d+(?:-[a-z\d]+(?:[.-][a-z\d]+)*)?)(?:\s|$)/i.test(card.title.trim())));
  const releaseLink = (item: ReleaseCardRef) => (
    <button type="button" className="link" onClick={() => onSelectCard?.(item.cardId)}>
      <b>{item.cardId}</b> {item.title}
    </button>
  );

  return (
    <section className="card-release-section" aria-label={L('上線版本', 'Target release')}>
      <div className="card-release-heading">
        <strong>{card.isRelease ? L('版本卡', 'Release card') : L('上線版本', 'Target release')}</strong>
        {canEdit && !card.isRelease && !editing && (
          <button type="button" className="btn xs" onClick={() => setEditing(true)}>
            {L('選版本…', 'Choose release…')}
          </button>
        )}
        {canEdit && card.isRelease && (
          <button type="button" className="btn xs" onClick={() => setAdding(open => !open)}>
            {adding ? L('取消', 'Cancel') : L('＋ 加卡', '+ Add card')}
          </button>
        )}
        {canMark && (!content || content.total === 0) && (
          <button
            type="button"
            className="btn xs"
            disabled={mutation.isPending}
            onClick={() => mutation.mutate({ body: { isRelease: !card.isRelease } })}
          >
            {card.isRelease ? L('取消版本卡標記', 'Unmark as release') : L('標為版本卡', 'Mark as release')}
          </button>
        )}
      </div>
      {!card.isRelease &&
        (card.release ? (
          releaseLink(card.release)
        ) : (
          <span className="muted">{L('未排版本', 'Unscheduled')}</span>
        ))}
      {canEdit &&
        card.release &&
        !!card.childCount &&
        (confirmGroup ? (
          <div className="card-release-heading">
            <span>
              {L(
                `將所有子卡的上線版本設為 ${card.release.title}？`,
                `Set the target release of all sub-cards to ${card.release.title}?`,
              )}
            </span>
            <button
              type="button"
              className="btn xs"
              disabled={scheduleGroup.isPending}
              onClick={() => scheduleGroup.mutate()}
            >
              {L('確定', 'Confirm')}
            </button>
            <button type="button" className="btn xs" onClick={() => setConfirmGroup(false)}>
              {L('取消', 'Cancel')}
            </button>
          </div>
        ) : (
          <button type="button" className="btn xs release-group-action" onClick={() => setConfirmGroup(true)}>
            {L('整組放進這版', 'Schedule all sub-cards')}
          </button>
        ))}
      {editing && (
        <div className="card-release-heading">
          <select
            aria-label={L('選擇上線版本', 'Choose target release')}
            value={card.release?.cardId ?? ''}
            disabled={mutation.isPending || options.isPending || options.isError}
            onChange={event => mutation.mutate({ body: { releaseCardId: event.target.value || null } })}
          >
            <option value="">{L('不放版本', 'No release')}</option>
            {card.release && !options.data?.items.some(item => item.cardId === card.release?.cardId) && (
              <option value={card.release.cardId}>
                {card.release.cardId} {card.release.title}
              </option>
            )}
            {options.data?.items.map(item => (
              <option key={item.cardId} value={item.cardId}>
                {item.cardId} {item.title} · {statusName(item.status)}
              </option>
            ))}
          </select>
          <button type="button" className="btn xs" onClick={() => setEditing(false)}>
            {L('關閉', 'Close')}
          </button>
          {options.isError && <span role="alert">{options.error.message}</span>}
        </div>
      )}
      {content && (
        <>
          <div className="card-release-heading">
            <span>
              {L(
                `完成 ${content.completed} / ${content.total} 張`,
                `${content.completed} / ${content.total} complete`,
              )}
            </span>
            <progress
              max={content.total || 1}
              value={content.completed}
              aria-label={L('版本進度', 'Release progress')}
            />
          </div>
          {adding && (
            <div className="card-release-search">
              <input
                type="search"
                aria-label={L('搜尋要加入版本的卡片', 'Search cards to add')}
                placeholder={L('輸入卡號或標題', 'Enter a card ID or title')}
                value={search}
                onChange={event => setSearch(event.target.value)}
              />
              {candidates.isError && <span role="alert">{candidates.error.message}</span>}
              {visibleCandidates?.map(candidate => (
                <button
                  key={candidate.cardId}
                  type="button"
                  className="btn xs"
                  disabled={mutation.isPending}
                  onClick={() => mutation.mutate({ target: candidate, body: { releaseCardId: card.cardId } })}
                >
                  {candidate.cardId} {candidate.title}
                </button>
              ))}
              {visibleCandidates?.length === 0 && (
                <span className="muted">{L('沒有符合的卡片', 'No matching cards')}</span>
              )}
            </div>
          )}
          {[...groups]
            .sort(([a], [b]) => Number(!a) - Number(!b))
            .map(([groupId, cards]) => (
              <div className="card-release-group" key={groupId}>
                <div className="card-release-heading">
                  {cards[0].parent ? releaseLink(cards[0].parent) : <b>{L('沒有母卡', 'No parent')}</b>}
                  <span className="muted" aria-label={L('分組完成數', 'Group completion')}>
                    {cards.filter(member => ['已完成', '已封存'].includes(member.status)).length}/
                    {cards.length}
                  </span>
                </div>
                <ul>
                  {cards.map(member => (
                    <li key={member.cardId}>
                      {releaseLink(member)} <span className="muted">{statusName(member.status)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
        </>
      )}
    </section>
  );
}
