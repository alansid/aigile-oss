// 管理後台技能頁的「平台共用」分頁：共用區的技能（上架一次，各專案選用）
import { useState } from 'react';
import { L } from '../../../shared/i18n';
import type { SkillItem } from '../types';
import { ReviewAlert } from './skill-bar';
import { SkillCard } from './skill-card';

export function SharedTabs({
  tab,
  count,
  projects,
  onTab,
}: {
  tab: 'projects' | 'shared';
  count: number;
  projects: number;
  onTab: (tab: 'projects' | 'shared') => void;
}) {
  return (
    <div className="sk-tabs" role="tablist" data-testid="skill-tabs">
      <button
        type="button"
        role="tab"
        aria-selected={tab === 'projects'}
        data-sk-tab="projects"
        onClick={() => onTab('projects')}
      >
        {L('各專案', 'Projects')} <span className="sk-n">{projects}</span>
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={tab === 'shared'}
        data-sk-tab="shared"
        onClick={() => onTab('shared')}
      >
        {L('平台共用', 'Shared')} <span className="sk-n">{count}</span>
      </button>
    </div>
  );
}

type Filter = 'all' | 'published' | 'pending' | 'rejected';

export function SharedLibrary({
  items,
  onOpen,
  onUpload,
}: {
  items: SkillItem[];
  onOpen: (skillId: string) => void;
  onUpload: () => void;
}) {
  const [filter, setFilter] = useState<Filter>('all');
  const count = (f: Filter) => items.filter(s => f === 'all' || s.status === f).length;
  const shown = items.filter(s => filter === 'all' || s.status === filter);
  const chips: [Filter, string][] = [
    ['all', L('全部', 'All')],
    ['published', L('已上架', 'Live')],
    ['pending', L('待核准', 'Pending')],
    ['rejected', L('已退回', 'Rejected')],
  ];
  return (
    <div data-testid="shared-library">
      <div className="sk-bar" role="group" aria-label={L('依狀態篩選', 'Filter by status')}>
        {chips.map(([value, label]) => (
          <button
            key={value}
            type="button"
            className="sk-chip"
            data-skf={value}
            aria-pressed={filter === value}
            onClick={() => setFilter(value)}
          >
            {label} <span className="sk-n">{count(value)}</span>
          </button>
        ))}
        <span className="grow" />
        <button type="button" className="btn primary" data-sk-shared-new onClick={onUpload}>
          {L('＋ 上架共用技能', '+ Add a shared skill')}
        </button>
      </div>
      <ReviewAlert items={items.filter(s => s.canReview)} onOpen={onOpen} />
      <div className="sk-grid">
        {shown.map(s => (
          <SkillCard key={s.skillId} skill={s} onOpen={() => onOpen(s.skillId)} />
        ))}
      </div>
      {!items.length && (
        <div className="empty-state" data-testid="shared-empty">
          <b>{L('還沒有共用技能', 'No shared skills yet')}</b>
          <p className="muted small">
            {L(
              '上架第一個共用技能後，各專案就能在技能頁選用。沒有任何共用技能時，專案技能頁不會出現「從共用區選用」。',
              'Once a shared skill is live, projects can pick it on their Skills page. With none, the “Pick from shared” button stays hidden.',
            )}
          </p>
        </div>
      )}
    </div>
  );
}
