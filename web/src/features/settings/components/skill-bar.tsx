// 技能庫上方：專案篩選、搜尋、新增，以及多專案提醒與待核准黃條（舊版 skillsViewHtml）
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
  onFilter: (projectId: string) => void;
  onQuery: (query: string) => void;
  onNew?: () => void;
}

export function SkillBar({ projects, items, filter, query, onFilter, onQuery, onNew }: BarProps) {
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
      {chip('', t('全部'), total)}
      {projects.slice(0, CHIPS).map(p => chip(p.id, p.name, p.count))}
      {!!more.length && (
        <Select
          className="sk-more"
          label={t('更多專案')}
          value={more.some(p => p.id === filter) ? filter : ''}
          options={[
            { value: '', label: t('更多 ▾'), keep: true },
            ...more.map(p => ({ value: p.id, label: `${p.name}（${p.count}）`, keep: true })),
          ]}
          onChange={onFilter}
        />
      )}
      <span className="grow" />
      <SearchInput
        className="sk-q"
        placeholder={t('找技能名稱或說明')}
        aria-label={t('找技能')}
        value={query}
        onValue={onQuery}
      />
      {onNew && (
        <button type="button" className="btn primary" data-sknew onClick={onNew}>
          {t('＋ 新增技能')}
        </button>
      )}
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
    <div className="sk-multi" role="note">
      {multi.slice(0, 3).map(a => (
        <p key={a.participantId} className="small warn-text">
          ⚠ <b>{a.name}</b>{' '}
          {L(
            `在 ${a.projectCount} 個專案，會拿到每個專案的技能`,
            `is in ${a.projectCount} projects and gets every project's skills`,
          )}
        </p>
      ))}
      {multi.length > 3 && (
        <p className="small muted">
          {L(
            `還有 ${multi.length - 3} 隻 AI 也在多個專案`,
            `${multi.length - 3} more AIs are in several projects`,
          )}
        </p>
      )}
    </div>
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
