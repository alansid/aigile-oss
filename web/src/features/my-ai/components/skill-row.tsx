// 技能分頁的一列
import { L, t } from '../../../shared/i18n';

export interface AiSkill {
  skillId: string;
  project: string;
  name: string;
  kind?: string;
  version: number;
  installedVersion?: number;
  state?: 'latest' | 'new' | 'fix';
  why?: string;
  description: string;
  sha256: string;
  hasScripts?: boolean;
  scripts?: number;
  allowed?: boolean;
  to?: string;
  roles?: string[];
}
const STATE = { latest: ['最新', 'green'], new: ['有新版', 'yellow'], fix: ['要處理', 'red'] } as const;

function Mark({ skill: s }: { skill: AiSkill }) {
  if (s.hasScripts && !s.allowed) return <span className="pill-tag yellow">{t('等你允許')}</span>;
  if (!s.state) return <span className="muted small">{t('純文字，會安裝')}</span>;
  const [label, tone] = STATE[s.state];
  return (
    <span className={`pill-tag ${tone}`}>
      {t(s.state === 'new' && !s.installedVersion ? '還沒裝' : label)}
    </span>
  );
}

function recipient(s: AiSkill) {
  if (s.to === 'ais') return t('指定給這隻');
  if (s.to === 'roles') return L(`發給 ${(s.roles ?? []).join('、')}`, `For ${(s.roles ?? []).join(', ')}`);
  return t('所有 AI');
}

interface Props {
  skill: AiSkill;
  projectName: (id: string) => string;
  onLook: () => void;
  onAllow: (value: boolean) => void;
}

export function SkillRow({ skill: s, projectName, onLook, onAllow }: Props) {
  const version =
    s.state === 'new' && s.installedVersion
      ? L(`第 ${s.installedVersion} 版 → 第 ${s.version} 版`, `v${s.installedVersion} → v${s.version}`)
      : L(`第 ${s.version} 版`, `v${s.version}`);
  return (
    <div className="sk-row">
      <div className="sk-main">
        <b>{s.name}</b>
        {s.kind === 'pack' && <span className="pill-tag blue">{t('技能包')}</span>}{' '}
        <span className="muted small">
          {projectName(s.project)} · {version} · {recipient(s)}
        </span>
        {s.hasScripts && (
          <span className="pill-tag purple">{L(`含腳本 ${s.scripts}`, `${s.scripts} scripts`)}</span>
        )}
        <div className="muted small" title={`SHA-256 ${s.sha256}`}>
          {s.description}
        </div>
        {s.state === 'fix' && s.why && <div className="small muted">{s.why}</div>}
      </div>
      <div className="sk-side">
        <Mark skill={s} />
        {s.hasScripts && (
          <div className="row">
            <button type="button" className="btn small" onClick={onLook}>
              {t('看腳本')}
            </button>
            <button
              type="button"
              className={s.allowed ? 'btn small' : 'btn small primary'}
              onClick={() => onAllow(!s.allowed)}
            >
              {t(s.allowed ? '收回允許' : '允許並同步到這台')}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
