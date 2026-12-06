import { useState, useSyncExternalStore, type ReactNode } from 'react';
import { t } from '../i18n';
import { Modal } from './modal';

export interface ConfirmOptions {
  title: string;
  message?: ReactNode;
  confirmText?: string;
  cancelText?: string;
  cancelPrimary?: boolean;
  danger?: boolean;
  /** 要打出這串字才能按確認（永久刪除） */
  expectText?: string;
}
type Ask = ConfirmOptions & { done: (ok: boolean) => void };
let current: Ask | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(fn => fn());
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

export function confirmDialog(options: ConfirmOptions) {
  return new Promise<boolean>(resolve => {
    current = {
      ...options,
      done: ok => {
        current = null;
        emit();
        resolve(ok);
      },
    };
    emit();
  });
}

export function ConfirmHost() {
  const ask = useSyncExternalStore(subscribe, () => current);
  const [typed, setTyped] = useState('');
  if (!ask) return null;
  const close = (ok: boolean) => {
    setTyped('');
    ask.done(ok);
  };
  const foot = (
    <>
      <button
        className={`btn${ask.cancelPrimary ? ' primary' : ''}`}
        autoFocus={ask.cancelPrimary}
        type="button"
        onClick={() => close(false)}
        data-close=""
        data-testid="confirm-cancel"
      >
        {ask.cancelText ?? t('取消')}
      </button>
      <button
        className={`btn ${ask.danger ? 'danger' : ask.cancelPrimary ? '' : 'primary'}`}
        type="button"
        autoFocus={!ask.expectText && !ask.cancelPrimary}
        disabled={!!ask.expectText && typed.trim() !== ask.expectText}
        onClick={() => close(true)}
        data-ok=""
        data-testid="confirm-ok"
      >
        {ask.confirmText ?? t('確認')}
      </button>
    </>
  );
  return (
    <Modal title={ask.title} size="narrow" className="confirm-root" onClose={() => close(false)} foot={foot}>
      {ask.message && <div className={`confirm-msg${ask.danger ? ' danger' : ''}`}>{ask.message}</div>}
      {ask.expectText && (
        <label className="field">
          {t(`請輸入「${ask.expectText}」確認`)}
          <input
            type="text"
            data-testid="confirm-expect"
            autoComplete="off"
            autoFocus
            value={typed}
            onChange={e => setTyped(e.target.value)}
          />
        </label>
      )}
    </Modal>
  );
}
