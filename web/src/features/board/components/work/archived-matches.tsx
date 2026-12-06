// 搜尋有字時一併搜已封存（另一組、預設收合）
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../../../shared/api/api';
import { keys } from '../../../../shared/api/keys';
import type { Card } from '../../../../shared/cards';
import { L } from '../../../../shared/i18n';
import { useWork } from '../../work/context';
import { setWorkState } from '../../work/store';
import { CardId } from './card-bits';
import { archivedTag } from './status-text';

function useArchivedSearch(q: string) {
  const [late, setLate] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setLate(q), 300);
    return () => clearTimeout(timer);
  }, [q]);
  const search = useQuery({
    queryKey: [...keys.cards(), 'archived-search', late],
    queryFn: async () => {
      // 沒有筆數上限：一頁 50 張，接著往下抓到沒有為止
      const all: Card[] = [];
      for (let offset = 0; ; offset += 50) {
        const params = `status=${encodeURIComponent('已封存')}&q=${encodeURIComponent(late)}&limit=50&offset=${offset}`;
        const page = await api<{ items: Card[]; hasMore?: boolean }>(`/api/cards?${params}`);
        all.push(...page.items);
        if (!page.hasMore) return all;
      }
    },
    enabled: !!late,
    gcTime: 0,
  });
  return late === q ? search.data : undefined;
}

export function ArchivedMatches({ listed, onOpen }: { listed: Card[]; onOpen: (id: string) => void }) {
  const { state, project, title } = useWork();
  const found = useArchivedSearch(state.q.trim());
  if (!state.q.trim() || state.filter === '已封存') return null;
  const hits = (found ?? []).filter(c => c.project === project && !listed.some(x => x.cardId === c.cardId));
  if (!hits.length) return null;
  const open = state.archOpen;
  return (
    <div className="arch-group">
      <button
        type="button"
        className="arch-group-head"
        data-arch-toggle
        aria-expanded={open}
        onClick={() => setWorkState({ archOpen: !open })}
      >
        {open
          ? L(`已封存 ${hits.length}（點一下收合）▴`, `Archived ${hits.length} (click to collapse) ▴`)
          : L(`已封存 ${hits.length}（收合中，點開）▾`, `Archived ${hits.length} (click to expand) ▾`)}
      </button>
      {open &&
        hits.map(c => (
          <button
            key={c.cardId}
            type="button"
            className="crow arch"
            data-card={c.cardId}
            onClick={() => onOpen(c.cardId)}
          >
            <CardId card={c} />
            <span className="crow-main">
              <span className="crow-title">{title(c)}</span>
            </span>
            <span className="crow-st">
              <span className="pill-tag grey">{archivedTag(c)}</span>
            </span>
          </button>
        ))}
    </div>
  );
}
