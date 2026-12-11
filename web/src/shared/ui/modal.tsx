import * as Dialog from '@radix-ui/react-dialog';
import type { HTMLAttributes, ReactNode } from 'react';
import { t } from '../i18n';

interface Props {
  title: string;
  size?: string;
  children: ReactNode;
  foot?: ReactNode;
  /** 標題下的一句話 */
  sub?: string;
  footClass?: string;
  /** 按 ×、Esc 時呼叫；點灰底不關（照舊） */
  onClose: () => void;
  className?: string;
  /** 自己畫標題區（要含 Dialog 標題：ModalTitle） */
  head?: ReactNode;
  /** 標題列 × 左邊的按鈕 */
  actions?: ReactNode;
  onHead?: (element: HTMLDivElement | null) => void;
  onBody?: (element: HTMLDivElement | null) => void;
  /** 加在 .modal 上的屬性 */
  contentProps?: HTMLAttributes<HTMLDivElement> & Record<`data-${string}`, string>;
  onOpenAutoFocus?: (event: Event) => void;
}

export const ModalTitle = Dialog.Title;
export const ModalContent = Dialog.Content;

export function ModalLayer({
  children,
  onClose,
  containerProps,
}: {
  children: ReactNode;
  onClose: () => void;
  containerProps?: HTMLAttributes<HTMLDivElement> & Record<`data-${string}`, string>;
}) {
  const tourOn = !!window.AigileTour?.active?.();
  return (
    <Dialog.Root open modal={!tourOn} onOpenChange={open => !open && onClose()}>
      <Dialog.Portal>
        <div {...containerProps}>{children}</div>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** 舊版 openModal 的外觀（.overlay > .modal），焦點與 Esc 由 Radix 管 */
export function Modal(props: Props) {
  const { title, size = '', children, foot, sub, footClass = '', onClose, className } = props;
  const { head, actions, onHead, onBody, contentProps, onOpenAutoFocus } = props;
  return (
    <ModalLayer onClose={onClose} containerProps={{ className }}>
      <div className="overlay">
        <ModalContent
          className={`modal ${size}`}
          aria-describedby={undefined}
          aria-modal="true"
          onInteractOutside={e => e.preventDefault()}
          onOpenAutoFocus={onOpenAutoFocus}
          {...contentProps}
        >
          <div className="modal-head" ref={onHead}>
            <div className="modal-titles">
              {head ?? (
                <>
                  <Dialog.Title asChild>
                    <h2>{title}</h2>
                  </Dialog.Title>
                  {sub && <p className="modal-sub">{sub}</p>}
                </>
              )}
            </div>
            {actions}
            <button
              className="btn icon modal-x"
              type="button"
              onClick={onClose}
              aria-label={t('關閉')}
              title={t('關閉')}
            >
              ×
            </button>
          </div>
          <div className="modal-body" ref={onBody}>
            {children}
          </div>
          {foot && <div className={`modal-foot ${footClass}`.trim()}>{foot}</div>}
        </ModalContent>
      </div>
    </ModalLayer>
  );
}
