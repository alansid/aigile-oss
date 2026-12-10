// 下拉選單：Radix 管鍵盤與焦點，樣式套舊版類名
import * as Dropdown from '@radix-ui/react-dropdown-menu';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import './menu.css';

export function Menu({ id, trigger, label, className, children, placement, onOpen }: Props) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (id !== 'av-menu') return;
    // 桌機、手機各有一個選單，只開看得到的那個
    const onToggle = (e: Event) =>
      setOpen(Boolean((e as CustomEvent<boolean>).detail) && !!triggerRef.current?.getClientRects().length);
    window.addEventListener('aigile:av-menu', onToggle);
    return () => window.removeEventListener('aigile:av-menu', onToggle);
  }, [id]);

  return (
    <Dropdown.Root
      modal={false}
      {...(id === 'av-menu'
        ? { open, onOpenChange: setOpen }
        : { onOpenChange: (next: boolean) => next && onOpen?.() })}
    >
      <Dropdown.Trigger asChild ref={triggerRef}>
        {trigger}
      </Dropdown.Trigger>
      <Dropdown.Portal>
        <Dropdown.Content
          id={id}
          className={className}
          aria-label={label}
          side={placement?.side}
          align={placement?.align ?? 'end'}
          sideOffset={placement?.sideOffset ?? 6}
          alignOffset={placement?.alignOffset}
          style={placement && { width: placement.width }}
          collisionPadding={8}
          onPointerDownOutside={e => {
            if ((e.target as Element | null)?.closest?.('.tour-pop')) e.preventDefault();
          }}
          onFocusOutside={e => {
            if ((e.target as Element | null)?.closest?.('.tour-pop')) e.preventDefault();
          }}
          onInteractOutside={e => {
            if ((e.target as Element | null)?.closest?.('.tour-pop')) e.preventDefault();
          }}
        >
          {children}
        </Dropdown.Content>
      </Dropdown.Portal>
    </Dropdown.Root>
  );
}
interface Props {
  id?: string;
  trigger: ReactNode;
  label: string;
  className: string;
  children: ReactNode;
  placement?: MenuPlacement;
  onOpen?: () => void;
}
/** 要自己指定位置、寬度的選單用；沒給就照舊對齊按鈕右緣 */
export interface MenuPlacement {
  side: 'bottom' | 'right';
  align: 'start' | 'end';
  sideOffset: number;
  alignOffset: number;
  width: number;
}
export const MenuItem = Dropdown.Item;
export const MenuSeparator = Dropdown.Separator;
