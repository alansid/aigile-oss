import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useParticipants } from '../../shared/api/queries';
import { api } from '../../shared/api/api';
import type { Project } from '../../shared/api/types';
import { L, lang } from '../../shared/i18n';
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
  children,
  error,
}: {
  label: string;
  count: number;
  children: ReactNode;
  error?: string;
}) {
  return (
    <section className="sr-sec" aria-label={label}>
      <h3>
        {label} <span className="muted small">{count}</span>
      </h3>
      {error ? (
        <p className="error" role="alert">
          {error}
        </p>
      ) : count ? (
        children
      ) : (
        <p className="muted small">{L('沒有符合的。', 'No matches.')}</p>
      )}
    </section>
  );
}

export function SiteSearch({ projects, project }: { projects: Project[]; project: string }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [results, setResults] = useState<SearchResults | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [searched, setSearched] = useState('');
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

  useEffect(() => {
    const onOpen = (e: Event) => {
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
    void runSearch(text);
  }

  function follow(projectId: string | undefined, page: 'work' | 'messages', id: string) {
    const view = projectId && projects.some(item => item.id === projectId) ? projectId : 'cross';
    const hash = page === 'work' ? '#card/' : '#msg-';
    void navigate(routePath({ view, page }, projects) + hash + encodeURIComponent(id));
    setOpen(false);
  }

  const projectName = (id?: string) => {
    const name = projects.find(item => item.id === id)?.name ?? id ?? '';
    return name === '預設專案' ? L(name, 'Default project') : name;
  };
  const title = L('全站搜尋', 'Search everywhere');
  return (
    <>
      <button
        type="button"
        className="btn icon tb-ico-btn"
        data-search-open
        aria-label={title}
        title={title}
        onClick={() => setOpen(true)}
      >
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
      </button>
      {open && (
        <Modal title={title} onClose={() => setOpen(false)} size="wide">
          <form className="row search-modal-form" onSubmit={search}>
            <input
              type="search"
              autoFocus
              className="grow"
              maxLength={50}
              aria-label={title}
              value={text}
              onChange={event => setText(event.target.value)}
            />
            <button type="submit" className="btn primary" disabled={busy}>
              {L('搜尋', 'Search')}
            </button>
          </form>
          <div id="search-res" className="search-res" aria-live="polite" aria-busy={busy}>
            {busy && <p className="muted">{L('搜尋中…', 'Searching…')}</p>}
            {!busy && searched && (
              <>
                <SearchSection label={L('卡片', 'Cards')} count={results?.cards.length ?? 0} error={error}>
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
                        {[item.statusName || item.status, projectName(item.project)]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </button>
                  ))}
                </SearchSection>
                <SearchSection
                  label={L('訊息', 'Messages')}
                  count={results?.messages.length ?? 0}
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
                        {[
                          item.createdAt &&
                            new Date(item.createdAt).toLocaleString(lang() === 'en' ? 'en' : 'zh-TW'),
                          projectName(item.project),
                        ]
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
