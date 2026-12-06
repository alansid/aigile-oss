// 個人設定 › 個人資料 的「我的介紹」與 AI 建議的介紹（舊版 renderIntro，/api/me/intro）
import { Fragment, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api } from '../../../../shared/api/api';
import { keys } from '../../../../shared/api/keys';
import { useProjects } from '../../../../shared/api/queries';
import { L, t } from '../../../../shared/i18n';
import { toast } from '../../../../shared/ui/toast';

type Field = 'business' | 'skills' | 'decisions' | 'contact';
const FIELDS: Field[] = ['business', 'skills', 'decisions', 'contact'];
const PATH = '/api/me/intro';
const KEY = ['my-intro'] as const;

interface IntroData {
  fields: Array<{
    field: string;
    project: string;
    value: string;
    updated_at: string;
    updatedByName: string;
  }>;
  projects: string[];
  canEdit: boolean;
  suggestions: Array<{
    id: string;
    field: string;
    project: string;
    value: string;
    reason?: string;
    proposerName: string;
  }>;
}

const label = (field: string) =>
  ({
    business: L('懂哪些業務或系統', 'Business areas or systems'),
    skills: L('擅長', 'Strengths'),
    decisions: L('能決定的事', 'Decisions I can make'),
    contact: L('怎麼問我比較好', 'How to ask me'),
    responsibility: L('負責什麼', 'Responsibilities'),
  })[field] ?? field;

const example = (field: Field) =>
  ({
    business: L('例如：帳務對帳', 'Example: account reconciliation'),
    skills: L('例如：釐清需求', 'Example: clarifying requirements'),
    decisions: L('例如：驗收標準', 'Example: acceptance criteria'),
    contact: L('例如：附上卡號和問題', 'Example: include the card and question'),
  })[field];

const length = (s: string) => Array.from(s).length;

export function IntroSection({ onLeave }: { onLeave: () => void }) {
  const { data, error } = useQuery({ queryKey: KEY, queryFn: () => api<IntroData>(PATH) });
  if (error) return <p className="error">{error.message}</p>;
  if (!data) return <p className="muted small">{t('載入中…')}</p>;
  return <IntroForm data={data} onLeave={onLeave} />;
}

function IntroForm({ data, onLeave }: { data: IntroData; onLeave: () => void }) {
  const qc = useQueryClient();
  const projects = useProjects().data?.items ?? [];
  const projName = (id: string) => projects.find(p => p.id === id)?.name ?? id;
  const saved = (field: Field) => data.fields.find(r => r.field === field && !r.project)?.value || '';
  const [edits, setEdits] = useState<Partial<Record<Field, string>>>({});
  const [busy, setBusy] = useState(false);
  const value = (field: Field) => (edits[field] ?? saved(field)).trim();
  const changed = FIELDS.filter(f => value(f) !== saved(f));
  const invalid = FIELDS.some(f => length(edits[f] ?? saved(f)) > 200);
  const recent = data.fields.find(r => !r.project);
  const values = FIELDS.map(value);
  const heads = [L('懂', 'Knows'), L('擅長', 'Strengths'), L('能決定', 'Decides'), L('怎麼問', 'How to ask')];
  const summary = Array.from(values.filter(Boolean).join(' · ')).slice(0, 150).join('');

  async function write(run: () => Promise<unknown>) {
    setBusy(true);
    try {
      await run();
      await qc.invalidateQueries({ queryKey: KEY });
      void qc.invalidateQueries({ queryKey: keys.team() });
      setEdits({});
      toast(L('已儲存', 'Saved'));
    } catch (err) {
      toast((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const input = (field: Field) =>
    data.canEdit ? (
      <label key={field} className="field">
        <b>{label(field)}</b>
        <span className="intro-input">
          <textarea
            data-intro-field={field}
            rows={2}
            placeholder={example(field)}
            aria-invalid={length(edits[field] ?? saved(field)) > 200}
            value={edits[field] ?? saved(field)}
            onChange={e => setEdits(prev => ({ ...prev, [field]: e.target.value }))}
          />
          <small>{length(edits[field] ?? saved(field))}/200</small>
        </span>
      </label>
    ) : (
      <div key={field} className="field">
        <b>{label(field)}</b>
        <p>{saved(field) || '—'}</p>
      </div>
    );

  return (
    <section data-my-intro="">
      <h3>{L('我的介紹', 'My introduction')}</h3>
      <p className="muted small">
        {L(
          '寫給團隊和 AI 看：你懂什麼、能決定什麼、怎麼找你。每欄最多 200 字，空著也可以。',
          'Tell your team and AI what you know, what you can decide and how to reach you. Each field is optional, up to 200 characters.',
        )}
      </p>
      {data.suggestions.map(s => {
        const where = s.project ? `${projName(s.project)} · ${label(s.field)}` : label(s.field);
        const resolve = (resolution: 'accept' | 'reject') =>
          void write(() =>
            api(`${PATH}/suggestions/${encodeURIComponent(s.id)}`, { method: 'POST', body: { resolution } }),
          );
        return (
          <div key={s.id} className="intro-suggestion">
            <span>
              ✦{' '}
              {L(
                `${s.proposerName} 建議在「${where}」加上「${s.value}」`,
                `${s.proposerName} suggests adding “${s.value}” to ${where}`,
              )}{' '}
              {s.reason ? L(`（${s.reason}）`, `(${s.reason})`) : ''}
            </span>
            <span className="intro-choices">
              <button
                type="button"
                className="btn small"
                data-choice="reject"
                onClick={() => resolve('reject')}
              >
                {L('不要', 'Dismiss')}
              </button>
              <button
                type="button"
                className="btn primary small"
                data-choice="accept"
                onClick={() => resolve('accept')}
              >
                {L('加上', 'Accept')}
              </button>
            </span>
          </div>
        );
      })}
      <div className="intro-columns">
        <div>
          {FIELDS.slice(0, 2).map(input)}
          <details className="ui-fold intro-extra" open={!matchMedia('(max-width:600px)').matches}>
            <summary>{L('更多欄位', 'More fields')}</summary>
            {FIELDS.slice(2).map(input)}
          </details>
          <p className="muted small">
            {L(
              '所有共同專案的成員和 AI 都看得到。銀行或客戶業務的細節，請寫在專案的「設定 › 成員與角色」。',
              'Everyone who shares a project with you, people and AIs, can see this. Put bank or customer details in project Settings › Members & roles.',
            )}
          </p>
          {data.projects.length > 0 && (
            <div className="intro-project-links">
              {data.projects.map((p, i) => (
                <span key={p}>
                  {i > 0 && ' · '}
                  <Link
                    className="link"
                    data-intro-project={p}
                    to={`/p/${encodeURIComponent(p)}/settings/roles`}
                    onClick={onLeave}
                  >
                    {projName(p)} › {L('成員與角色', 'Members & roles')}
                  </Link>
                </span>
              ))}
            </div>
          )}
        </div>
        <aside className="intro-preview">
          <b>{L('成員看到的介紹', 'Member preview')}</b>
          <dl>
            {heads.map((h, i) => (
              <Fragment key={h}>
                <dt>{h}</dt>
                <dd>{values[i] || '—'}</dd>
              </Fragment>
            ))}
          </dl>
          <b>{L('AI 看到的摘要', 'AI summary')}</b>
          <p>{summary || '—'}</p>
        </aside>
      </div>
      <footer className="intro-footer">
        <small>
          {L('上次更新', 'Last updated')} ·{' '}
          {recent ? `${recent.updated_at.slice(0, 10)} · ${recent.updatedByName}` : '—'}
        </small>
        {data.canEdit && (
          <button
            type="button"
            className="btn primary"
            data-save=""
            disabled={busy || invalid || !changed.length}
            onClick={() =>
              void write(() =>
                api(PATH, {
                  method: 'PATCH',
                  body: { edits: changed.map(field => ({ field, project: '', value: value(field) })) },
                }),
              )
            }
          >
            {L('儲存', 'Save')}
          </button>
        )}
      </footer>
    </section>
  );
}
