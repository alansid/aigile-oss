// 技能庫上方：專案篩選、搜尋、新增，以及多專案提醒與待核准黃條（舊版 skillsViewHtml）
import type { ReactNode } from 'react';
import { L, t } from '../../../shared/i18n';
import { Select } from '../../../shared/ui/select';
import type { SkillItem, SkillsLibraryResponse } from '../types';
import { SearchInput } from '../../../shared/ui/search-input';

type Project = SkillsLibraryResponse['projects'][number];
const CHIPS = 4;

interface BarProps {
  projects: Project[];
  items: SkillItem[];
  filter: string;
  query: string;
  showHeader?: boolean;
  intro?: ReactNode;
  onFilter: (projectId: string) => void;
  onQuery: (query: string) => void;
  onNew?: () => void;
  /** 從共用區選用（有上架中的共用技能、又能管理這個專案時才有） */
  onPick?: () => void;
}

export function SkillBar({
  projects,
  items,
  filter,
  query,
  showHeader = false,
  intro,
  onFilter,
  onQuery,
  onNew,
  onPick,
}: BarProps) {
  const total = items.filter(s => s.status !== 'removed' && s.status !== 'rejected').length;
  const chip = (value: string, label: string, count: number) => (
    <button
      key={value}
      type="button"
      className="sk-chip"
      data-skf={value}
      aria-pressed={filter === value}
      onClick={() => onFilter(value)}
    >
      {label} <span className="sk-n">{count}</span>
    </button>
  );
  const more = projects.slice(CHIPS);
  return (
    <div className="sk-bar" role="group" aria-label={t('依專案篩選')}>
      <div className={`sk-bar-top${showHeader ? ' with-head' : ''}`}>
        {showHeader && (
          <header className="adm-section-head sk-head-inline">
            <h2 className="adm-h">{L('技能', 'Skills')}</h2>
            <p className="muted small adm-desc">
              {L('檢視及管理專案技能', 'View and manage project skills')}
            </p>
          </header>
        )}
        <div className="sk-bar-actions">
          <SearchInput
            className="sk-q"
            placeholder={L('找技能名稱或說明', 'Search skills')}
            aria-label={t('找技能')}
            value={query}
            onValue={onQuery}
          />
          {onPick && (
            <button type="button" className="btn" data-skpick onClick={onPick}>
              {L('從共用區選用', 'Pick from shared')}
            </button>
          )}
          {onNew && (
            <button type="button" className="btn primary" data-sknew onClick={onNew}>
              {t('＋ 新增技能')}
            </button>
          )}
        </div>
      </div>
      {intro}
      <div className="sk-bar-chips">
        {chip('', t('全部'), total)}
        {projects.slice(0, CHIPS).map(p => chip(p.id, p.name, p.count))}
        {!!more.length && (
          <Select
            className="ui-sel--sk sk-more"
            label={t('更多專案')}
            value={more.some(p => p.id === filter) ? filter : ''}
            options={[
              { value: '', label: L('更多', 'More'), keep: true },
              ...more.map(p => ({ value: p.id, label: `${p.name}（${p.count}）`, keep: true })),
            ]}
            onChange={onFilter}
          />
        )}
      </div>
    </div>
  );
}

/** 同一隻 AI 在兩個以上專案：只寫數字 */
export function MultiProjectNote({ projects }: { projects: Project[] }) {
  const multi = [
    ...new Map(
      projects
        .flatMap(p => p.ais ?? [])
        .filter(a => a.projectCount > 1)
        .map(a => [a.participantId, a]),
    ).values(),
  ];
  if (!multi.length) return null;
  return (
    <details className="sk-multi" role="note">
      <summary className="small warn-text sk-multi-summary">
        ⚠{' '}
        {L(
          `${multi.length} 隻 AI 在多個專案，會拿到每個專案的技能 ▸`,
          `${multi.length} ${multi.length === 1 ? 'AI is' : 'AIs are'} in multiple projects and ${multi.length === 1 ? 'gets' : 'get'} every project's skills ▸`,
        )}
      </summary>
      <ul className="sk-multi-list">
        {multi.map(a => (
          <li key={a.participantId} className="small warn-text">
            <b>{a.name}</b>{' '}
            {L(
              `在 ${a.projectCount} 個專案，會拿到每個專案的技能`,
              `is in ${a.projectCount} projects and gets every project's skills`,
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}

export function ReviewAlert({ items, onOpen }: { items: SkillItem[]; onOpen: (skillId: string) => void }) {
  const first = items[0];
  if (!first) return null;
  const named = items
    .slice(0, 2)
    .map(s =>
      L(
        `${s.uploadedBy.name} 上傳的 ${s.name} v${s.version}（含腳本 ${s.scripts} 個）`,
        `${s.name} v${s.version} by ${s.uploadedBy.name} (${s.scripts} scripts)`,
      ),
    )
    .join(L('、', ', '));
  return (
    <div className="sk-alert" role="status">
      ⏳ <b>{L(`${items.length} 個技能等你核准上架`, `${items.length} skills await your approval`)}</b>：
      {named}
      {items.length > 2 ? '…' : ''}
      <span className="grow" />
      <button
        type="button"
        className="btn small"
        data-skc={first.skillId}
        onClick={() => onOpen(first.skillId)}
      >
        {t('看腳本並核准')}
      </button>
    </div>
  );
}
