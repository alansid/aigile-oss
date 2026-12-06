import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useParticipants } from '../../shared/api/queries';
import { api } from '../../shared/api/api';
import type { Project } from '../../shared/api/types';
import { columnName } from '../../shared/cards/logic';
import { L, lang, t } from '../../shared/i18n';
import { projectDisplayName } from '../../shared/permissions/projects';
import { Avatar } from '../../shared/ui/avatar';
import { Modal } from '../../shared/ui/modal';
import { routePath } from './logic';

interface CardHit {
  cardId: string;
  title: string;
  project: string;
  statusName?: string;
  status?: string;
}

interface MessageHit {
  messageId: string;
  text: string;
  project?: string;
  createdAt?: string;
  author?: { name?: string };
}

interface SearchResults {
  cards: CardHit[];
  messages: MessageHit[];
  cardTotal?: number;
  cardsMore?: boolean;
  messagesMore?: boolean;
  nextBefore?: string | null;
}

function hitIndex(text: string, query: string) {
  return text.toLowerCase().indexOf(query.toLowerCase());
}

function highlight(text: string, query: string): ReactNode {
  const index = hitIndex(text, query);
  if (index < 0) return text;
  const end = index + query.length;
  return (
    <>
      {text.slice(0, index)}
      <mark>{text.slice(index, end)}</mark>
      {text.slice(end)}
    </>
  );
}

function snippet(text: string, query: string): ReactNode {
  const line = text.replace(/\s+/g, ' ');
  const start = Math.max(0, hitIndex(line, query) - 30);
  const end = start + 90;
  return (
    <>
      {start > 0 && '…'}
      {highlight(line.slice(start, end), query)}
      {end < line.length && '…'}
    </>
  );
}

function SearchSection({
  label,
  count,
  total,
  more,
  loading,
  onMore,
  children,
  error,
}: {
  label: string;
  count: number;
  total?: number;
  more?: boolean;
  loading?: boolean;
  onMore?: () => void;
  children: ReactNode;
  error?: string;
}) {
  return (
    <section className="sr-sec" aria-label={label}>
      <h3>
        {label}{' '}
        <span className="muted small">
          {total !== undefined && total > count ? `${count} / ${total}` : count}
          {total === undefined && more ? '+' : ''}
        </span>
      </h3>
      {error ? (
        <p className="error" role="alert">
          {error}
        </p>
      ) : count ? (
        <>
          {children}
          {more && onMore && (
            <button
              type="button"
              className="link small sr-more"
              data-sr-more
              disabled={loading}
              onClick={onMore}
            >
              {loading ? L('載入中…', 'Loading…') : L('載入更多', 'Load more')}
            </button>
          )}
        </>
      ) : (
        <p className="muted small">{L('沒有符合的。', 'No matches.')}</p>
      )}
    </section>
  );
}

function formatMsgTime(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function SiteSearch({
  projects,
  project,
  desktop = false,
}: {
  projects: Project[];
  project: string;
  desktop?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const toolbarButton = useRef<HTMLButtonElement>(null);
  const [text, setText] = useState('');
  const [results, setResults] = useState<SearchResults | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [searched, setSearched] = useState('');
  const [moreBusy, setMoreBusy] = useState<'cards' | 'messages' | null>(null);
  const request = useRef(0);
  const participants = useParticipants();
  const people = participants.data ?? [];
  const hasProject = projects.some(item => item.id === project);
  const names = new Map(people.map(person => [person.participantId, person.name]));
  const ownerOf = (id: string | undefined) => (id ? names.get(id) : undefined);
  const matches = !searched
    ? []
    : people
        .filter(
          person =>
            (!hasProject || person.projects?.includes(project)) &&
            [person.name, person.role, person.shortCode, ownerOf(person.ownerParticipantId)].some(
              value => value && hitIndex(value, searched) >= 0,
            ),
        )
        .slice(0, 10);
  const navigate = useNavigate();
  const runSearch = useCallback(
    async (raw: string) => {
      const q = raw.trim();
      if ([...q].length < 2 && !(/^[1-9]$/.test(q) && hasProject)) return;
      const id = ++request.current;
      setBusy(true);
      setError('');
      setResults(null);
      setSearched(q);
      const params = new URLSearchParams({ q });
      if (/^\d+$/.test(q) && hasProject) params.set('project', project);
      try {
        const found = await api<SearchResults>(`/api/search?${params}`);
        if (request.current === id) setResults(found);
      } catch (err) {
        if (request.current === id) setError((err as Error).message);
      } finally {
        if (request.current === id) setBusy(false);
      }
    },
    [hasProject, project],
  );

  // 載入更多：接著上一次的搜尋往下抓一頁（不另算搜尋次數），接在目前結果後面
  async function loadMore(kind: 'cards' | 'messages') {
    if (!results || moreBusy) return;
    const params = new URLSearchParams({ q: searched, only: kind });
    if (/^\d+$/.test(searched) && hasProject) params.set('project', project);
    if (kind === 'cards') params.set('cardOffset', String(results.cards.length));
    else if (results.nextBefore) params.set('before', results.nextBefore);
    const id = request.current;
    setMoreBusy(kind);
    try {
      const page = await api<SearchResults>(`/api/search?${params}`);
      if (request.current !== id) return;
      setResults(prev =>
        prev
          ? kind === 'cards'
            ? {
                ...prev,
                cards: [...prev.cards, ...page.cards],
                cardsMore: page.cardsMore,
                cardTotal: page.cardTotal,
              }
            : {
                ...prev,
                messages: [...prev.messages, ...page.messages],
                messagesMore: page.messagesMore,
                nextBefore: page.nextBefore,
              }
          : prev,
      );
    } catch (err) {
      if (request.current === id) setError((err as Error).message);
    } finally {
      setMoreBusy(null);
    }
  }

  useEffect(() => {
    const onOpen = (e: Event) => {
      if (!toolbarButton.current?.closest('.topbar, .mobile-top')?.getClientRects().length) return;
      const detail = (e as CustomEvent<string | { q?: string } | null | undefined>).detail;
      const q = (typeof detail === 'string' ? detail : (detail?.q ?? '')).trim();
      setOpen(true);
      setText(q);
      if (q) void runSearch(q);
    };
    window.addEventListener('aigile:open-search', onOpen);
    return () => window.removeEventListener('aigile:open-search', onOpen);
  }, [runSearch]);

  function search(event: FormEvent) {
    event.preventDefault();
    const q = text.trim();
    if ([...q].length < 2 && !(/^[1-9]$/.test(q) && hasProject)) return;
    setOpen(true);
    void runSearch(text);
  }

  function follow(projectId: string | undefined, page: 'work' | 'messages', id: string) {
    const view = projectId && projects.some(item => item.id === projectId) ? projectId : 'cross';
    const hash = page === 'work' ? '#card/' : '#msg-';
    void navigate(routePath({ view, page }, projects) + hash + encodeURIComponent(id));
    setOpen(false);
  }

  const projectName = (id?: string) => {
    return id ? projectDisplayName(id, projects.find(item => item.id === id)?.name) : '';
  };
  const title = L('全站搜尋', 'Search everywhere');
  const fieldLabel = L('搜尋卡片、訊息、成員', 'Search cards, messages, members');
  const searchIcon = (
    <svg
      className="ui-ico"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="11" cy="11" r="6.5" />
      <path d="M16 16l4.5 4.5" />
    </svg>
  );
  return (
    <>
      {desktop ? (
        <button
          ref={toolbarButton}
          type="button"
          className="tb-ico-btn tb-search-toggle"
          data-search-open
          data-tb-search-toggle
          aria-label={title}
          onClick={() => setOpen(true)}
        >
          {searchIcon}
        </button>
      ) : (
        <button
          ref={toolbarButton}
          type="button"
          className="top-btn"
          data-search-open
          aria-label={title}
          onClick={() => setOpen(true)}
        >
          {searchIcon}
        </button>
      )}
      {open && (
        <Modal title={L('搜尋', 'Search')} onClose={() => setOpen(false)} size="wide">
          <form className="search-modal-form" data-search-form role="search" onSubmit={search}>
            <input
              type="search"
              autoFocus
              maxLength={50}
              enterKeyHint="search"
              placeholder={fieldLabel}
              aria-label={fieldLabel}
              value={text}
              onChange={event => setText(event.target.value)}
            />
          </form>
          <div id="search-res" className="search-res" aria-live="polite" aria-busy={busy}>
            {busy && <p className="muted">{L('搜尋中…', 'Searching…')}</p>}
            {!busy && searched && (
              <>
                <SearchSection
                  label={L('卡片', 'Cards')}
                  count={results?.cards.length ?? 0}
                  total={results?.cardTotal}
                  more={results?.cardsMore}
                  loading={moreBusy === 'cards'}
                  onMore={() => void loadMore('cards')}
                  error={error}
                >
                  {results?.cards.map(item => (
                    <button
                      key={item.cardId}
                      type="button"
                      className="sr-row"
                      data-sr-card={item.cardId}
                      onClick={() => follow(item.project, 'work', item.cardId)}
                    >
                      <span className="sr-k">{highlight(item.cardId, searched)}</span>
                      <span className="sr-t">{highlight(item.title, searched)}</span>
                      <span className="sr-m muted small">
                        {[
                          item.statusName &&
                          item.statusName !== item.status &&
                          item.statusName !== columnName(item.status ?? '')
                            ? item.statusName
                            : item.status
                              ? t(columnName(item.status))
                              : '',
                          projectName(item.project),
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </button>
                  ))}
                </SearchSection>
                <SearchSection
                  label={L('訊息', 'Messages')}
                  count={results?.messages.length ?? 0}
                  more={results?.messagesMore}
                  loading={moreBusy === 'messages'}
                  onMore={() => void loadMore('messages')}
                  error={error}
                >
                  {results?.messages.map(item => (
                    <button
                      key={item.messageId}
                      type="button"
                      className="sr-row"
                      data-sr-msg={item.messageId}
                      onClick={() => follow(item.project, 'messages', item.messageId)}
                    >
                      <span className="sr-k">{item.author?.name ?? '?'}</span>
                      <span className="sr-t">{snippet(item.text, searched)}</span>
                      <span className="sr-m muted small">
                        {[item.createdAt && formatMsgTime(item.createdAt), projectName(item.project)]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </button>
                  ))}
                </SearchSection>
                <SearchSection
                  label={L('成員', 'Members')}
                  count={matches.length}
                  error={participants.error?.message}
                >
                  {matches.map(person => {
                    const role = lang() === 'en' ? person.builtinRoleEn || person.role : person.role;
                    const owner = ownerOf(person.ownerParticipantId);
                    return (
                      <button
                        key={person.participantId}
                        type="button"
                        className="sr-row"
                        data-sr-person={person.name}
                        onClick={() => {
                          const view = hasProject
                            ? project
                            : person.projects?.find(id => projects.some(item => item.id === id)) || 'cross';
                          void navigate(routePath({ view, page: 'team' }, projects));
                          setOpen(false);
                        }}
                      >
                        <Avatar of={person} />
                        <span className="sr-t">{highlight(person.name, searched)}</span>
                        <span className="sr-m muted small">
                          {highlight(role ?? '', searched)}
                          {person.shortCode && <> · {highlight(person.shortCode, searched)}</>}
                          {owner && (
                            <>
                              {' '}
                              · {L('所屬', 'Owner')} {highlight(owner, searched)}
                            </>
                          )}
                        </span>
                      </button>
                    );
                  })}
                </SearchSection>
              </>
            )}
          </div>
        </Modal>
      )}
    </>
  );
}
