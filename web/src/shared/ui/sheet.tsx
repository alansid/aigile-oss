import * as Dialog from '@radix-ui/react-dialog';
import type { ReactNode } from 'react';
import './overlays.css';

interface Props {
  className?: string;
  /** 按 Esc 時呼叫；點灰底不關（照舊） */
  onClose: () => void;
  children: ReactNode;
}

/** 舊版原生 <dialog class="ma-launch-dialog"> 的外觀；標題用 SheetTitle */
export function Sheet({ className = '', onClose, children }: Props) {
  return (
    <Dialog.Root open onOpenChange={open => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="sheet-shade" />
        <Dialog.Content
          className={`ma-launch-dialog sheet ${className}`}
          aria-describedby={undefined}
          aria-modal="true"
          onInteractOutside={e => e.preventDefault()}
        >
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function SheetTitle({ children }: { children: ReactNode }) {
  return (
    <Dialog.Title asChild>
      <h2>{children}</h2>
    </Dialog.Title>
  );
}
