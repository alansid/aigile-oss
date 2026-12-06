// 收件匣各區塊共用的外框與批次列
import type { ReactNode } from 'react';
import { L, t } from '../../../../shared/i18n';

export function Section({ className = '', dot = '', title, count, countClass = '', hint, children }: Props) {
  return (
    <section className={`wsugg ${className}`}>
      <div className="wsugg-head">
        <span className={`wdot ${dot}`} />
        <h3>{title}</h3>
        <span className={`wcount ${countClass}`}>{count}</span>
        {hint && <span className="muted small">{hint}</span>}
      </div>
      {children}
    </section>
  );
}
interface Props {
  className?: string;
  dot?: string;
  title: string;
  count: number;
  countClass?: string;
  hint?: string;
  children: ReactNode;
}

export function BatchBar({ className, label, allLabel, all, onAll, selected, children }: BarProps) {
  return (
    <div className={`batch-bar ${className}`} role="group" aria-label={label}>
      <label className="sugg-check ask-all">
        <input
          type="checkbox"
          data-batch-all=""
          checked={all}
          aria-label={allLabel}
          onChange={e => onAll(e.target.checked)}
        />{' '}
        <span className="small">{t('全選')}</span>
      </label>
      <span className="small">
        {L('已選', 'Selected')} <b>{selected}</b>
      </span>
      {children}
    </div>
  );
}
interface BarProps {
  className: string;
  label: string;
  allLabel: string;
  all: boolean;
  onAll: (on: boolean) => void;
  selected: number;
  children: ReactNode;
}

export function RowCheck({ checked, label, onChange, attr, value }: CheckProps) {
  return (
    <label className="sugg-check">
      <input
        type="checkbox"
        {...{ [attr]: value }}
        checked={checked}
        aria-label={label}
        onChange={e => onChange(e.target.checked)}
      />
    </label>
  );
}
interface CheckProps {
  checked: boolean;
  label: string;
  onChange: (on: boolean) => void;
  attr: `data-${string}`;
  value: string;
}
