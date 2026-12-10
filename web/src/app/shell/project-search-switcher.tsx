// 專案多的時候：頂端搜尋框＋清單。焦點一直在框裡，↑↓ 移動、Enter 進入、Esc 先清字再關
// 不用下拉選單元件：它會把打字當成跳選、滑鼠經過時搶走輸入框焦點
import * as Popover from '@radix-ui/react-popover';
import { useEffect, useId, useState, type KeyboardEvent, type ReactNode } from 'react';
import { L, t } from '../../shared/i18n';
import type { MenuPlacement } from '../../shared/ui/menu';
import { SearchInput } from '../../shared/ui/search-input';
import { matches, moveActive } from './project-switcher-logic';
import { SwitcherRow } from './project-switcher-row';

interface Props {
  trigger: ReactNode;
  placement?: MenuPlacement;
  onOpen: () => void;
  ids: string[];
  current: string;
  label: (id: string) => string;
  counts: Record<string, number>;
  onPick: (id: string) => void;
  onManage?: () => void;
}
const MANAGE = 'manage';

export function ProjectSearchSwitcher(p: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(-1);
  const uid = useId();
  const optionId = (id: string) => `${uid}-${id}`;

  const found = p.ids.filter(id => matches(p.label(id), query));
  const cross = matches(p.label('cross'), query);
  const empty = !found.length && !cross;
  const rows = empty ? [] : [...found, ...(cross ? ['cross'] : []), ...(p.onManage ? [MANAGE] : [])];
  const activeId = rows[active] === undefined ? undefined : optionId(rows[active]);

  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView({ block: 'nearest' });
  }, [activeId]);

  const search = (value: string) => {
    setQuery(value);
    setActive(value.trim() ? 0 : -1);
  };
  const choose = (id: string) => {
    setOpen(false);
    if (id === MANAGE) p.onManage?.();
    else p.onPick(id);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    // 注音、拼音選字時的 Enter 和方向鍵是給輸入法的
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setActive(moveActive(active, e.key === 'ArrowDown' ? 1 : -1, rows.length));
    } else if (e.key === 'Enter' && rows[active] !== undefined) {
      e.preventDefault();
      choose(rows[active]);
    }
  };
  const option = (id: string) => (
    <li
      key={id}
      id={optionId(id)}
      role="option"
      aria-selected={rows[active] === id}
      aria-current={id === p.current}
      onClick={() => choose(id)}
    >
      <SwitcherRow label={p.label(id)} count={p.counts[id]} query={query} />
    </li>
  );

  return (
    <Popover.Root
      open={open}
      onOpenChange={next => {
        if (next) {
          p.onOpen();
          search('');
        }
        setOpen(next);
      }}
    >
      <Popover.Trigger asChild>{p.trigger}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="ps-list ps-menu"
          aria-label={t('切換專案')}
          collisionPadding={8}
          side={p.placement?.side}
          align={p.placement?.align}
          sideOffset={p.placement?.sideOffset}
          alignOffset={p.placement?.alignOffset}
          style={{ width: p.placement?.width }}
          onEscapeKeyDown={e => {
            if (e.isComposing) e.preventDefault();
            else if (query) {
              e.preventDefault();
              search('');
            }
          }}
        >
          <SearchInput
            className="ps-search"
            role="combobox"
            aria-expanded="true"
            aria-controls={`${uid}-list`}
            aria-activedescendant={activeId}
            aria-label={L('搜尋專案', 'Search projects')}
            placeholder={L('搜尋專案', 'Search projects')}
            autoComplete="off"
            value={query}
            onValue={search}
            onKeyDown={onKeyDown}
          />
          {empty ? (
            <p className="ps-empty" role="status">
              {L(`沒有符合「${query.trim()}」的專案。`, `No project matches “${query.trim()}”.`)}
              <br />
              {L('Esc 清除搜尋', 'Esc clears the search')}
            </p>
          ) : (
            <div className="ps-box" role="listbox" id={`${uid}-list`} aria-label={t('切換專案')}>
              {!!found.length && (
                <ul role="none" className="ps-scroll">
                  {found.map(option)}
                </ul>
              )}
              <ul role="none" className="ps-foot">
                {!!found.length && (cross || p.onManage) && <li className="ps-sep" role="presentation" />}
                {cross && option('cross')}
                {p.onManage && (
                  <li
                    id={optionId(MANAGE)}
                    role="option"
                    aria-selected={rows[active] === MANAGE}
                    className="ps-act"
                    data-ps-manage=""
                    onClick={() => choose(MANAGE)}
                  >
                    {L('管理專案', 'Manage projects')}
                  </li>
                )}
              </ul>
            </div>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
