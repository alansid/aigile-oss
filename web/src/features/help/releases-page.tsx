import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { version as appVersion } from '../../../../package.json';
import { api } from '../../shared/api/api';
import { getToken } from '../../shared/auth/session';
import { workspaceId } from '../../shared/auth/store';
import { L, lang, t } from '../../shared/i18n';
import { filterReleases, releaseTitle, type ReleasesRes } from './logic';

export function ReleasesPage() {
  const [tab, setTab] = useState<'list' | 'flows'>('list');
  const [query, setQuery] = useState('');
  const [hit, setHit] = useState(() => (location.hash.startsWith('#v') ? location.hash.slice(2) : ''));

  const relQ = useQuery({
    queryKey: ['releases', 'list'],
    queryFn: () => api<ReleasesRes>('/api/releases'),
  });

  const flowsQ = useQuery({
    queryKey: ['releases', 'flows'],
    queryFn: async () => {
      const token = getToken();
      const headers: Record<string, string> = {};
      if (token) headers.Authorization = `Bearer ${token}`;
      // 伺服器只認 X-Aigile-Workspace；送別的名字會落回自己的主工作區
      if (workspaceId && workspaceId !== 'default') headers['X-Aigile-Workspace'] = workspaceId;
      const res = await fetch('/api/flows', { headers });
      if (!res.ok) throw new Error('Failed to load flows');
      return res.text();
    },
    enabled: tab === 'flows',
  });

  const isEn = lang() === 'en';
  const list = relQ.data ? filterReleases(relQ.data.items, query, isEn) : [];

  return (
    <div className="stack" data-testid="releases-page">
      <div className="work-head">
        <div className="work-title">
          <h2>{L('版本紀錄', 'Releases')}</h2>
          <span className="muted small">
            v{appVersion} ·{' '}
            <span>
              {tab === 'flows'
                ? L('每個功能從開始到完成怎麼走', 'How each feature works end to end')
                : L('每一版新增了什麼、修好了什麼', 'What was added and fixed in each release')}
            </span>
          </span>
        </div>
        <div className="seg-scope" role="tablist" aria-label={L('分頁', 'Tabs')}>
          <button
            type="button"
            role="tab"
            data-rel-tab="list"
            aria-selected={tab === 'list'}
            aria-pressed={tab === 'list'}
            onClick={() => setTab('list')}
          >
            {L('版本紀錄', 'Releases')}
          </button>
          <button
            type="button"
            role="tab"
            data-rel-tab="flows"
            aria-selected={tab === 'flows'}
            aria-pressed={tab === 'flows'}
            onClick={() => setTab('flows')}
          >
            {L('流程圖', 'Flows')}
          </button>
        </div>
      </div>

      {tab === 'flows' ? (
        <section className="wpanel md-doc">
          {flowsQ.isLoading ? (
            <p className="muted">{t('載入中…')}</p>
          ) : flowsQ.data ? (
            <pre style={{ whiteSpace: 'pre-wrap' }}>{flowsQ.data}</pre>
          ) : (
            <p className="muted">{L('流程圖讀不到，請重新整理。', 'Unable to load flows.')}</p>
          )}
        </section>
      ) : relQ.isLoading ? (
        <p className="muted">{t('載入中…')}</p>
      ) : !relQ.data ? (
        <p className="muted">{L('版本紀錄讀不到，請重新整理。', 'Unable to load releases.')}</p>
      ) : (
        <>
          <div className="row">
            <input
              id="rel-q"
              type="search"
              placeholder={L('搜尋版本、卡號或關鍵字', 'Search version, card ID, or keyword')}
              value={query}
              onChange={e => {
                setQuery(e.target.value);
                setHit('');
              }}
            />
          </div>

          {relQ.data.incidents && relQ.data.incidents.length > 0 && !query.trim() && (
            <section className="wpanel rel-incidents">
              <b>{L('事故對照', 'Incidents')}</b>
              {relQ.data.incidents.map((i, idx) => (
                <div key={idx} className="small">
                  {i.fix}（v{i.fixVersion}）← {i.cause}（
                  <button type="button" className="link small" onClick={() => setHit(i.causeVersion)}>
                    v{i.causeVersion}
                  </button>
                  ）：{i.note}
                </div>
              ))}
            </section>
          )}

          <section className="rel-list">
            {list.length ? (
              list.map(r => (
                <article
                  key={r.version}
                  id={`v${r.version}`}
                  className={`rel-item${hit === r.version ? ' hit' : ''}`}
                >
                  <div className="rel-head">
                    <b>v{r.version}</b>
                    <span className="muted small">
                      {new Date(r.at).toLocaleDateString(isEn ? 'en-US' : 'zh-TW')}
                    </span>
                    {r.cards.map(c => (
                      <span key={c} className="cid-chip">
                        {c}
                      </span>
                    ))}
                  </div>
                  {r.fixes.map((f, idx) => (
                    <div key={idx} className="rel-inc fix">
                      🩹 {f.cause}（
                      <button type="button" className="link small" onClick={() => setHit(f.causeVersion)}>
                        v{f.causeVersion}
                      </button>
                      ）：{f.note}
                    </div>
                  ))}
                  {r.causes.map((c, idx) => (
                    <div key={idx} className="rel-inc cause">
                      ⚠ {c.fix}（
                      <button type="button" className="link small" onClick={() => setHit(c.fixVersion)}>
                        v{c.fixVersion}
                      </button>
                      ）：{c.note}
                    </div>
                  ))}
                  <ul className="rel-commits">
                    {r.commits.map((c, idx) => (
                      <li key={idx}>
                        {c.sha && <code>{c.sha} </code>}
                        {releaseTitle(c, isEn)}
                      </li>
                    ))}
                  </ul>
                </article>
              ))
            ) : (
              <p className="muted">{L('找不到符合的版本。', 'No matching releases.')}</p>
            )}
          </section>
        </>
      )}
    </div>
  );
}
