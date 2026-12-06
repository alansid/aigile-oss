// 同步前：含腳本的技能一次列出要允許哪些（預設全勾）
import { L, t } from '../i18n';
import type { AllowStep } from './use-skill-sync';

interface Props {
  step: AllowStep;
  sending: boolean;
  onChange: (next: AllowStep | null) => void;
  onGo: (allowed: { aiId: string; skillId: string }[]) => void;
  onLook: (skillId: string) => void;
}

export function SyncAllow({ step, sending, onChange, onGo, onLook }: Props) {
  const toggle = (index: number, checked: boolean) =>
    onChange({ ...step, pairs: step.pairs.map((p, i) => (i === index ? { ...p, checked } : p)) });
  return (
    <>
      <p>
        <b>{t('這幾個技能含腳本，要你允許才會裝')}</b>
        {t('（預設全勾，取消勾選的這次不裝）：')}
      </p>
      <div className="sy-allow">
        {step.pairs.map((p, i) => (
          <label className="check" key={`${p.ai.aiId}:${p.skill.skillId}`}>
            <input type="checkbox" checked={p.checked} onChange={e => toggle(i, e.target.checked)} />{' '}
            {L(
              `${p.skill.name} 第 ${p.skill.version} 版（腳本 ${p.skill.scripts} 個）→ ${p.ai.name}`,
              `${p.skill.name} v${p.skill.version} (${p.skill.scripts} scripts) → ${p.ai.name}`,
            )}{' '}
            <button type="button" className="link small" onClick={() => onLook(p.skill.skillId)}>
              {t('看腳本')}
            </button>
          </label>
        ))}
      </div>
      <p className="muted small">
        {t('允許後腳本會放進 AI 的技能資料夾，執行時照它工具本身的權限。新版要重新允許。')}
      </p>
      <div className="row">
        <button type="button" className="btn" onClick={() => onChange(null)}>
          {t('取消')}
        </button>
        <button
          type="button"
          className="btn primary"
          disabled={sending}
          onClick={() =>
            onGo(step.pairs.filter(p => p.checked).map(p => ({ aiId: p.ai.aiId, skillId: p.skill.skillId })))
          }
        >
          {t('允許並同步')}
        </button>
      </div>
    </>
  );
}
