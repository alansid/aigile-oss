import { useState } from 'react';
import { L } from '../../../shared/i18n';
import { Select } from '../../../shared/ui/select';
import type { WorkflowSkill, WorkflowSkillRef, WorkflowStepConfig } from '../types';
import './workflow-step-skills.css';

export function WorkflowStepSkills({
  step,
  catalog,
  onChange,
}: {
  step: WorkflowStepConfig;
  catalog: WorkflowSkill[];
  onChange: (patch: Partial<WorkflowStepConfig>) => void;
}) {
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(false);
  const selected = step.skills ?? [];
  const term = search.trim().toLowerCase();
  const matches = catalog.filter(skill =>
    [skill.name, skill.description, ...skill.roles].join(' ').toLowerCase().includes(term),
  );

  function change(skills: WorkflowSkillRef[]) {
    if (!step.text) {
      if (skills.length <= 30) onChange({ skills });
      setLimit(skills.length > 30);
      return;
    }
    const oldLines = step.text.lines;
    const skillLines = oldLines.filter(
      line => line.as !== 'check' && /^(?:用技能|use skills?)(?:\s+|$)/i.test(line.text.trim()),
    );
    const others = oldLines.filter(line => !skillLines.includes(line));
    const groups: string[] = [];
    for (const ref of skills) {
      const name = ref.name + (ref.version === null ? '' : `@${ref.version}`);
      const last = groups.at(-1);
      if (last && last.length + name.length + 1 <= 200) groups[groups.length - 1] = last + '、' + name;
      else groups.push('用技能 ' + name); // i18n-ok: persisted workflow grammar
    }
    const tooMany = skills.length > 30 || others.length + groups.length > 40;
    setLimit(tooMany);
    if (tooMany) return;
    onChange({
      skills,
      text: {
        ...step.text,
        lines: [
          ...others,
          ...groups.map((text, index) => ({
            id:
              skillLines[index]?.id ??
              `skill_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`,
            text,
          })),
        ],
      },
    });
  }

  function remove(name: string) {
    change(selected.filter(ref => ref.name !== name));
  }

  return (
    <section className="fe-skills stack" aria-label={L('使用技能', 'Skills')}>
      <h4>{L('使用技能', 'Skills')}</h4>
      {selected.map(ref => {
        const skill = catalog.find(
          candidate => candidate.name === ref.name && candidate.status === 'published',
        );
        const versions = [
          ...new Set([...(skill?.versions ?? []), ...(ref.version === null ? [] : [ref.version])]),
        ];
        const missing = !skill || (ref.version !== null && !skill.versions.includes(ref.version));
        return (
          <div key={ref.name} className="fe-skill-row" data-skill-ref={ref.name}>
            <b>{ref.name}</b>
            <Select
              label={L(`${ref.name} 版本`, `${ref.name} version`)}
              value={ref.version === null ? '' : String(ref.version)}
              disabled={!skill}
              options={[
                { value: '', label: L('跟最新版', 'Follow latest'), keep: true },
                ...versions.map(version => ({
                  value: String(version),
                  label: L(`第 ${version} 版`, `v${version}`),
                  keep: true,
                })),
              ]}
              onChange={value =>
                change(
                  selected.map(old =>
                    old === ref ? { ...ref, version: value ? Number(value) : null } : old,
                  ),
                )
              }
            />
            {missing ? (
              <span className="fe-skill-warning">{L('已下架', 'Unavailable')}</span>
            ) : (
              ref.version !== null &&
              ref.version < skill.version && (
                <span className="fe-skill-update">{L('有新版', 'Update available')}</span>
              )
            )}
            <button
              type="button"
              className="link"
              aria-label={L(`移除 ${ref.name}`, `Remove ${ref.name}`)}
              onClick={() => remove(ref.name)}
            >
              ×
            </button>
          </div>
        );
      })}
      <details>
        <summary>{L('＋ 加技能', '＋ Add skills')}</summary>
        <input
          type="search"
          aria-label={L('搜尋技能', 'Search skills')}
          placeholder={L('搜尋技能', 'Search skills')}
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
        <div className="fe-skill-options">
          {matches.map(skill => (
            <label key={skill.id} className="fe-skill-option">
              <input
                type="checkbox"
                data-skill-toggle={skill.name}
                disabled={skill.status !== 'published'}
                checked={skill.status === 'published' && selected.some(ref => ref.name === skill.name)}
                onChange={e =>
                  e.target.checked
                    ? change([...selected, { name: skill.name, version: null }])
                    : remove(skill.name)
                }
              />
              <span>
                <b>{skill.name}</b> · {L(`第 ${skill.version} 版`, `v${skill.version}`)}
                {skill.hasScripts && L(' · 含腳本', ' · Scripts included')}
                {skill.status !== 'published' && L(' · 等上架', ' · Pending approval')}
                <small className="muted">
                  {[skill.description, ...skill.roles].filter(Boolean).join(' · ')}
                </small>
              </span>
            </label>
          ))}
          {!matches.length && (
            <p className="muted">
              {catalog.length
                ? L('找不到技能', 'No matching skills')
                : L('這個專案還沒有技能', 'This project has no skills yet')}
            </p>
          )}
        </div>
      </details>
      {limit && <p role="alert">{L('這一步的規則已達上限', 'This step has reached its rule limit')}</p>}
    </section>
  );
}
