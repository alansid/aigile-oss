// 改發給誰：所有 AI／指定角色／指定 AI（舊版 skTargetPicker）
import { useState } from 'react';
import { L, t } from '../i18n';
import type { SkillDetail, SkillProject } from './skill-types';

type Mode = 'all' | 'roles' | 'ais';
interface Props {
  skill: SkillDetail;
  project: SkillProject;
  busy: boolean;
  onCancel: () => void;
  onSave: (body: { roles?: string[]; aiIds?: string[] }) => void;
}

const flip = (list: string[], key: string) =>
  list.includes(key) ? list.filter(k => k !== key) : [...list, key];

export interface TargetInit {
  roles?: string[];
  aiIds?: string[];
}

/** 發給誰的狀態；project 換了就把不在專案的 AI 拿掉 */
export function useSkillTarget(project: SkillProject | undefined, init: TargetInit = {}) {
  const [mode, setMode] = useState<Mode>(init.aiIds?.length ? 'ais' : init.roles?.length ? 'roles' : 'all');
  const [roles, setRoles] = useState<string[]>(init.roles ?? []);
  const [chosen, setChosen] = useState<string[]>(init.aiIds ?? []);
  const [more, setMore] = useState(false);
  const picked = chosen.filter(id => (project?.ais ?? []).some(a => a.participantId === id));
  const valid = mode === 'all' || (mode === 'roles' ? roles.length > 0 : picked.length > 0);
  const body: TargetInit = mode === 'ais' ? { aiIds: picked } : { roles: mode === 'roles' ? roles : [] };
  return {
    project,
    init,
    mode,
    setMode,
    roles,
    setRoles,
    picked,
    setPicked: setChosen,
    more,
    setMore,
    valid,
    body,
  };
}

export function SkillTargetPicker({ target }: { target: ReturnType<typeof useSkillTarget> }) {
  const { project, init, mode, setMode, roles, setRoles, picked, setPicked, more, setMore, valid } = target;
  const ais = project?.ais ?? [];
  const options = project?.roles ?? [];
  const used = new Set(ais.map(a => a.roleKey));
  const main = options.filter(o => used.has(o.key) || (init.roles ?? []).includes(o.key));
  const rest = options.filter(o => !main.includes(o));
  // 舊資料的角色（例如 BU）
  const old = (init.roles ?? [])
    .filter(k => !options.some(o => o.key === k))
    .map(k => ({ key: k, label: k }));
  const roleLabel = (key: string) => options.find(o => o.key === key)?.label ?? key;
  const count =
    mode === 'all'
      ? ais.length
      : ais.filter(a => (mode === 'roles' ? roles.includes(a.roleKey) : picked.includes(a.participantId)))
          .length;
  const modes: [Mode, string][] = [
    ['all', '所有 AI'],
    ['roles', '指定角色'],
    ['ais', '指定 AI'],
  ];
  return (
    <div className="sk-to">
      <div className="sk-to-modes" role="radiogroup" aria-label={t('發給誰')}>
        {modes.map(([key, label]) => (
          <button
            type="button"
            key={key}
            className="sk-to-mode"
            data-sk-mode={key}
            role="radio"
            aria-checked={mode === key}
            onClick={() => setMode(key)}
          >
            {t(label)}
          </button>
        ))}
      </div>
      {mode === 'roles' && (
        <div className="sk-up-roles" role="group" aria-label={t('角色')}>
          {[...main, ...old, ...(more ? rest : [])].map(o => (
            <button
              type="button"
              key={o.key}
              className="sk-up-role"
              data-skrole={o.key}
              aria-pressed={roles.includes(o.key)}
              onClick={() => setRoles(flip(roles, o.key))}
            >
              {o.label}
            </button>
          ))}
          {!more && !!rest.length && (
            <button
              type="button"
              className="link small sk-to-more"
              data-sk-more
              onClick={() => setMore(true)}
            >
              {L(`更多角色（${rest.length}）`, `More roles (${rest.length})`)}
            </button>
          )}
        </div>
      )}
      {mode === 'ais' &&
        (ais.length ? (
          <div className="sk-to-ais" role="group" aria-label="AI">
            {ais.map(a => (
              <button
                type="button"
                key={a.participantId}
                className="sk-to-ai"
                data-sk-ai={a.participantId}
                aria-pressed={picked.includes(a.participantId)}
                onClick={() => setPicked(flip(picked, a.participantId))}
              >
                <b>{a.name}</b>
                <span className="muted small">
                  {a.roleKey ? roleLabel(a.roleKey) : '—'}
                  {a.owner ? ' · ' + a.owner : ''}
                </span>
              </button>
            ))}
          </div>
        ) : (
          <p className="muted small">{t('這個專案還沒有 AI。')}</p>
        ))}
      <p className="field-hint sk-to-n" aria-live="polite">
        {valid
          ? L(`會裝到 ${count} 隻 AI。`, `Installs on ${count} AIs.`)
          : t(mode === 'roles' ? '先選角色。' : '先選 AI。')}
      </p>
    </div>
  );
}

export function SkillTarget({ skill, project, busy, onCancel, onSave }: Props) {
  const target = useSkillTarget(project, skill);
  return (
    <>
      <SkillTargetPicker target={target} />
      <div className="row">
        <button type="button" className="btn" data-sktocancel onClick={onCancel}>
          {t('取消')}
        </button>
        <button
          type="button"
          className="btn primary"
          data-sktosave
          disabled={!target.valid || busy}
          onClick={() => onSave(target.body)}
        >
          {t(busy ? '儲存中…' : '儲存')}
        </button>
      </div>
      <p className="muted small">{t('存了就生效：新加入的 AI 主人會收到通知，被拿掉的同步後移除。')}</p>
    </>
  );
}
