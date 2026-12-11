// 放在 textarea 旁邊（同一個父層）就有 # 卡片選單：↑↓ 移動、Enter／Tab／點選插入、Esc 關閉
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useProjects } from '../api/queries';
import { cardColumn, columnName, NOTE_TYPE, useCardsCache, type Card } from '../cards';
import { L, lang, t } from '../i18n';
import { cardTitle } from '../todo';
import { cardRefCandidates, findCardRefTrigger, type CardRefScope, type CardRefTrigger } from './logic';

interface Menu extends CardRefTrigger {
  items: Card[];
  index: number;
}

function statusText(card: Card) {
  if (card.type === NOTE_TYPE) {
    return t(card.status === '已完成' ? '已整理' : card.status === '已封存' ? '已封存' : '收集中');
  }
  const column = cardColumn(card);
  if (card.statusName && card.statusName !== card.status && column === card.status) return card.statusName;
  return column === '待確認' ? L('等確認', 'In review') : t(columnName(column));
}

function Mark({ text, q }: { text: string; q: string }) {
  const at = q ? text.toLowerCase().indexOf(q) : -1;
  if (at < 0) return text;
  return (
    <>
      {text.slice(0, at)}
      <mark>{text.slice(at, at + q.length)}</mark>
      {text.slice(at + q.length)}
    </>
  );
}

/** 抽屜、私訊、對話框裡浮在外面才不會被裁掉；群組輸入框用 CSS 定位 */
function place(textarea: HTMLTextAreaElement, list: HTMLUListElement) {
  const host = textarea.closest('.dcompose, .dm-comp, .modal');
  list.classList.toggle('pick-float', !!host);
  if (!host) return;
  const r = textarea.getBoundingClientRect();
  const mobile = innerWidth < 900;
  const dm = textarea.closest('.dm-comp');
  const around = (dm || textarea.closest('.dcompose, .att-box, .field') || textarea).getBoundingClientRect();
  const above = r.top - 12;
  const below = innerHeight - r.bottom - 12;
  const up = above >= 200 || above >= below;
  const width = mobile
    ? Math.min(innerWidth - 16, Math.max(240, around.width))
    : dm
      ? Math.min(innerWidth - 16, Math.max(400, around.width))
      : Math.min(420, Math.max(300, r.width));
  const wanted = mobile ? around.left : dm ? Math.min(around.left, around.right - width) : r.left;
  const px = (n: number) => Math.round(n) + 'px';
  Object.assign(list.style, {
    left: px(Math.max(8, Math.min(innerWidth - width - 8, wanted))),
    width: px(width),
    minWidth: px(width),
    maxWidth: 'calc(100vw - 16px)',
    maxHeight: px(Math.min(260, Math.max(120, up ? above : below))),
    top: up ? 'auto' : px(r.bottom + 6),
    bottom: up ? px(innerHeight - r.top + 6) : 'auto',
  });
}

/** 受控欄位要用原生 setter 改值再發 input，React 的 onChange 才收得到 */
function replaceText(textarea: HTMLTextAreaElement, menu: CardRefTrigger, insert: string) {
  const value = textarea.value.slice(0, menu.start) + insert + textarea.value.slice(menu.end);
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(textarea, value);
  const caret = menu.start + insert.length;
  textarea.focus();
  textarea.setSelectionRange(caret, caret);
  textarea.dispatchEvent(new Event('input', { bubbles: true }));
}

export function CardPicker({ id, ...scope }: CardRefScope & { id?: string }) {
  const listRef = useRef<HTMLUListElement>(null);
  const cardQuery = useCardsCache();
  const cards = cardQuery.data?.byId;
  const projects = useProjects().data?.items;
  const [menu, setMenu] = useState<Menu | null>(null);
  const { project, allProjects, mine, selfId } = scope;
  const data = useRef({ cards, projects, scope });
  const api = useRef<{ pick: (index: number) => void; refresh: () => void }>({
    pick: () => {},
    refresh: () => {},
  });
  useLayoutEffect(() => {
    data.current = { cards, projects, scope: { project, allProjects, mine, selfId } };
    api.current.refresh();
  }, [cards, projects, project, allProjects, mine, selfId]);

  useEffect(() => {
    let current: Menu | null = null;
    // 按過 Esc 的那個 # 不再自動打開
    let dismissed = -1;
    let composing = false;
    let closing: number | undefined;
    const field = () => listRef.current?.parentElement?.querySelector('textarea') ?? null;
    const show = (next: Menu | null) => {
      current = next;
      setMenu(next);
    };
    const update = (textarea: HTMLTextAreaElement, selectedId?: string) => {
      // 送出中欄位暫停用會觸發 focusout；回來繼續打字就不要被延後的關閉蓋掉
      window.clearTimeout(closing);
      const found = findCardRefTrigger(textarea.value.slice(0, textarea.selectionStart));
      if ((found?.start ?? -1) !== dismissed) dismissed = -1;
      if (!found || found.start === dismissed) return show(null);
      const { cards, projects, scope } = data.current;
      const items = cardRefCandidates(
        Object.values(cards ?? {}),
        found.query,
        card => cardTitle(card, projects ?? []),
        scope,
      );
      const index = items.findIndex(card => card.cardId === selectedId);
      show({ ...found, items, index: items.length ? Math.max(0, index) : -1 });
    };
    const pick = (index: number) => {
      const textarea = field();
      const card = current?.items[index];
      if (!textarea || !current || !card) return;
      const at = current;
      dismissed = -1;
      show(null);
      replaceText(textarea, at, card.cardId + ' ');
    };
    api.current = {
      pick,
      refresh: () => {
        const textarea = field();
        if (current && textarea && textarea === document.activeElement && !composing) {
          update(textarea, current.items[current.index]?.cardId);
        }
      },
    };

    const mine = (e: Event) => (e.target === field() ? (e.target as HTMLTextAreaElement) : null);
    const onInput = (e: Event) => {
      const textarea = mine(e);
      if (textarea && !composing && !(e as InputEvent).isComposing) update(textarea);
    };
    const onClick = (e: Event) => {
      const textarea = mine(e);
      if (textarea) update(textarea);
    };
    const onComposition = (e: Event) => {
      const textarea = mine(e);
      if (!textarea) return;
      composing = e.type === 'compositionstart';
      if (!composing) update(textarea);
    };
    const onFocusOut = (e: Event) => {
      if (mine(e)) closing = window.setTimeout(() => show(null), 150);
    };
    // 在 window 的 capture 階段處理，才擋得住欄位的 Enter 送出和視窗的 Esc 關閉
    const onKey = (e: KeyboardEvent) => {
      if (!mine(e) || !current || composing || e.isComposing || e.keyCode === 229) return;
      const stop = () => {
        e.preventDefault();
        e.stopPropagation();
      };
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        stop();
        const n = current.items.length;
        if (n) show({ ...current, index: (current.index + (e.key === 'ArrowDown' ? 1 : n - 1)) % n });
      } else if (e.key === 'Enter' || e.key === 'Tab') {
        // 沒有結果：關掉選單，按鍵照原本的作用（Enter 送出）
        if (!current.items[current.index]) return show(null);
        stop();
        pick(current.index);
      } else if (e.key === 'Escape') {
        stop();
        dismissed = current.start;
        show(null);
      }
    };
    const events = [
      ['input', onInput],
      ['click', onClick],
      ['compositionstart', onComposition],
      ['compositionend', onComposition],
      ['focusout', onFocusOut],
      ['keydown', onKey as EventListener],
    ] as const;
    for (const [name, fn] of events) window.addEventListener(name, fn, true);
    return () => {
      window.clearTimeout(closing);
      for (const [name, fn] of events) window.removeEventListener(name, fn, true);
    };
  }, []);

  useLayoutEffect(() => {
    const list = listRef.current;
    const textarea = list?.parentElement?.querySelector('textarea');
    if (!menu || !list || !textarea) return;
    place(textarea, list);
    list.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [menu]);

  const q = menu?.query.trim().toLowerCase() ?? '';
  const projectName = (project: string) => {
    const name = projects?.find(p => p.id === project)?.name || project;
    return lang() === 'en' && name === '預設專案' ? 'Default project' : name;
  };
  const heading = () => {
    if (menu?.query) return L(`符合「${menu.query}」`, `Matching “${menu.query}”`);
    if (scope.allProjects || !scope.project) {
      return L('最近更新的卡 · 你的專案', 'Recently updated cards · your projects');
    }
    const name = projectName(scope.project);
    return L(`最近更新的卡 · ${name}`, `Recently updated cards · ${name}`);
  };

  return (
    <ul
      ref={listRef}
      id={id}
      className="mention-list"
      role="listbox"
      aria-label={t('選擇卡片')}
      hidden={!menu}
      onMouseDown={e => {
        const row = (e.target as Element).closest('li[data-i]');
        e.preventDefault();
        if (row) api.current.pick(Number(row.getAttribute('data-i')));
      }}
    >
      {menu && (
        <>
          {menu.items.length ? (
            <>
              <li className="mention-grp" role="presentation">
                {heading()}
              </li>
              {menu.items.map((card, i) => (
                <li
                  key={card.cardId}
                  role="option"
                  className="card-pick-row"
                  data-i={i}
                  aria-selected={i === menu.index}
                >
                  <span className="cid">
                    <Mark text={card.cardId} q={q} />
                  </span>
                  <span className="card-pick-title">
                    <Mark text={cardTitle(card, projects ?? [])} q={q} />
                  </span>
                  {scope.allProjects && (
                    <span className="ptag" data-p={card.project}>
                      {projectName(card.project)}
                    </span>
                  )}
                  <span className="cst" data-st={cardColumn(card)}>
                    {statusText(card)}
                  </span>
                </li>
              ))}
            </>
          ) : !cardQuery.data?.loaded && (cardQuery.isPending || cardQuery.isFetching) ? (
            <li className="card-pick-empty" role="status">
              {t('載入中…')}
            </li>
          ) : (
            <li className="card-pick-empty" role="status">
              <b>{L(`找不到符合「${menu.query}」的卡。`, `No cards match “${menu.query}”.`)}</b>
              <span className="muted small">
                {L(
                  `試試卡號數字或標題的其他字；按 Esc 照打 #${menu.query}。`,
                  `Try the card number or other words from the title. Press Esc to keep typing #${menu.query}.`,
                )}
              </span>
            </li>
          )}
          <li className="mention-grp mention-tip card-pick-tip" role="presentation">
            {L(
              '↑↓ 選 · Enter 插入 · Esc 關閉（照打 #）',
              '↑↓ to move · Enter to insert · Esc to close (type # as is)',
            )}
          </li>
        </>
      )}
    </ul>
  );
}
