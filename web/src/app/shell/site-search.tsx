import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useParticipants } from '../../shared/api/queries';
import { api } from '../../shared/api/api';
import type { Project } from '../../shared/api/types';
import { L } from '../../shared/i18n';
import { Modal } from '../../shared/ui/modal';
import { routePath } from './logic';

interface SearchHit {
  cardId?: string;
  messageId?: string;
  title?: string;
  text?: string;
  project?: string;
}
interface SearchResults {
  cards: SearchHit[];
  messages: SearchHit[];
}

export function SiteSearch({ projects, project }: { projects: Project[]; project: string }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [results, setResults] = useState<SearchResults | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [searched, setSearched] = useState('');
  const people = useParticipants().data ?? [];
  const matches = searched
    ? people
        .filter(person =>
          [person.name, person.role, person.shortCode].some(value => value?.toLowerCase().includes(searched)),
        )
        .slice(0, 10)
    : [];
  const navigate = useNavigate();
  async function search(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const q = text.trim();
    if (q.length < 2 && !(/^[1-9]$/.test(q) && projects.some(item => item.id === project))) return;
    setBusy(true);
    setError('');
    try {
      const params = new URLSearchParams({ q });
      if (/^\d+$/.test(q) && projects.some(item => item.id === project)) params.set('project', project);
      setSearched(q.toLowerCase());
      setResults(await api<SearchResults>(`/api/search?${params}`));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function follow(hit: SearchHit) {
    const view = hit.project || 'cross';
    const id = hit.cardId || hit.messageId;
    if (!id) return;
    const page = hit.cardId ? 'work' : 'messages';
    void navigate(
      routePath({ view, page }, projects) + (hit.cardId ? '#card/' : '#msg-') + encodeURIComponent(id),
    );
    setOpen(false);
  }
  const title = L('全站搜尋', 'Search everywhere');
  return (
    <>
      <button
        type="button"
        className="btn icon"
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
          <form className="row" onSubmit={event => void search(event)}>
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
          {error && <p role="alert">{error}</p>}
          {results && (
            <div className="stack">
              {!results.cards.length && !results.messages.length && !matches.length && (
                <p>{L('找不到結果', 'No results')}</p>
              )}
              {(
                [
                  ['cards', L('卡片', 'Cards')],
                  ['messages', L('訊息', 'Messages')],
                ] as const
              ).map(
                ([key, label]) =>
                  results[key].length > 0 && (
                    <section key={key}>
                      <h3>{label}</h3>
                      {results[key].map(item => (
                        <button
                          key={item.cardId || item.messageId}
                          type="button"
                          className="sr-row"
                          onClick={() => follow(item)}
                        >
                          {(item.title || item.text || '').slice(0, 160)}
                        </button>
                      ))}
                    </section>
                  ),
              )}
            </div>
          )}
          {!!matches.length && (
            <section>
              <h3>{L('成員', 'Members')}</h3>
              {matches.map(person => (
                <button
                  type="button"
                  className="sr-row"
                  key={person.participantId}
                  onClick={() => {
                    const view = person.projects?.includes(project)
                      ? project
                      : person.projects?.find(id => projects.some(item => item.id === id)) || 'cross';
                    void navigate(routePath({ view, page: 'team' }, projects));
                    setOpen(false);
                  }}
                >
                  <b>{person.name}</b> <span>{person.role}</span>
                </button>
              ))}
            </section>
          )}
        </Modal>
      )}
    </>
  );
}
