// 專案設定 › 審查（舊版 openReviewSettings）：負責人、管理員能改，其他人看清單；開了流程的專案只留共用設定
import { useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../../shared/api/api';
import { keys } from '../../../shared/api/keys';
import { L, lang, t } from '../../../shared/i18n';
import { toast } from '../../../shared/ui/toast';
import { EligibleFold, type RvPerson } from './review-eligible';
import { mcTime } from './model-types';

interface ReviewStep {
  stepId: string;
  flowId: string;
  flowName: string;
  name: string;
  review: { who: string; need: number; needHuman?: boolean; roles?: string[] };
}

interface Settings {
  cards: string;
  who: string;
  roles: string[];
  members: string[];
  need: number;
  needHuman: boolean;
  differ: string;
  notOwner: boolean;
  localFallback: boolean;
  diffUpload: boolean;
  humanPass: string;
}

interface ReviewData {
  canEdit: boolean;
  flow?: { steps: ReviewStep[] } | null;
  sharedKeys?: (keyof Settings)[];
  settings: Settings;
  eligible?: RvPerson[];
  ais?: RvPerson[];
  log?: { at: string; byName?: string; text: string }[];
  diffUploadDefault?: boolean;
  /** 開了流程設定：能不能傳逐行內容改看流程裡每個程式庫自己的開關 */
  contentFromFlow?: { url: string; allowContent: boolean }[];
  /** 審查頁舊的「送審附 diff」值；跟流程設定不同時提醒 */
  contentLegacy?: boolean;
}

type Option<V> = [V, string];

const CARDS: Option<string>[] = [
  ['off', '不審'],
  ['code', '只有程式卡'],
  ['all', '全部的卡'],
];
const WHO: Option<string>[] = [
  ['any', '人或 AI'],
  ['ai', '只有 AI'],
  ['human', '只有人'],
];
const WHO_PICK: Option<string>[] = [
  ['roles', '指定角色'],
  ['members', '指定成員'],
];
const NEED: Option<number>[] = [
  [1, '1'],
  [2, '2'],
];
const DIFFER: [string, string, string][] = [
  ['any', '不限', '不是作者就好（預設）'],
  ['model', '不同模型', '同一家也可以，新舊版本算不同'],
  ['vendor', '不同家', '例如 Claude 寫、Codex 審'],
];
const HUMAN_PASS: [string, string, string][] = [
  ['separate', '分開按', '通過後再按一次「同意 commit」（預設）'],
  ['combined', '一起算', '通過就等於同意 commit'],
];

const parseRoles = (text: string) =>
  text
    .split(/[、,，\s]+/)
    .map(s => s.trim())
    .filter(Boolean);

const labelOf = (list: [unknown, string, ...string[]][], value: unknown) =>
  t(list.find(([v]) => v === value)?.[1] ?? '—');

export function SettingsReviewSection({
  projectId,
  editable,
  onOpenWorkflow,
}: {
  projectId: string;
  editable: boolean;
  onOpenWorkflow?: () => void;
}) {
  const qc = useQueryClient();
  const path = `/api/projects/${encodeURIComponent(projectId)}/review-settings`;
  const queryKey = [...keys.projects(), projectId, 'review-settings'];
  const q = useQuery({ queryKey, queryFn: () => api<ReviewData>(path) });

  if (q.isLoading) return <p className="muted">{t('載入中…')}</p>;
  if (!q.data) return <p className="error">{(q.error as Error)?.message}</p>;
  const props = { data: q.data, projectId, onOpenWorkflow };

  if (!editable || !q.data.canEdit) return <ReviewReadOnly {...props} />;
  return (
    <ReviewForm
      key={JSON.stringify(q.data.settings)}
      {...props}
      path={path}
      onSaved={() => qc.invalidateQueries({ queryKey })}
    />
  );
}

interface ViewProps {
  data: ReviewData;
  projectId: string;
  onOpenWorkflow?: () => void;
}

function ContentFromFlow({ data, onOpenWorkflow }: { data: ReviewData; onOpenWorkflow?: () => void }) {
  return (
    <div data-rv-content-flow>
      <p className="muted small">
        {L(
          '由流程設定決定：每個程式庫各自設「可傳程式內容」，這裡不用再設。',
          'Set per repository in the workflow settings ("Allow code content"); nothing to set here.',
        )}
      </p>
      <ul className="muted small">
        {(data.contentFromFlow ?? []).map(r => (
          <li key={r.url}>
            {r.url}：
            {r.allowContent
              ? L('可以傳逐行內容', 'line-by-line content allowed')
              : L('只列檔名與行數', 'file names and line counts only')}
          </li>
        ))}
      </ul>
      {(data.contentFromFlow ?? []).some(r => r.allowContent !== data.contentLegacy) && (
        <p className="muted small" data-rv-content-mismatch>
          {L(
            `審查頁舊的「送審附 diff」是${data.contentLegacy ? '開' : '關'}，跟這裡不同；現在一律照流程設定。`,
            `The old "Include a diff" switch here is ${data.contentLegacy ? 'on' : 'off'}, which differs; the workflow setting is used.`,
          )}
        </p>
      )}
      {onOpenWorkflow && (
        <button type="button" className="link small" onClick={onOpenWorkflow}>
          {L('到流程設定 ›', 'Open workflow settings ›')}
        </button>
      )}
    </div>
  );
}

function FlowBox({ data, onOpenWorkflow }: { data: ReviewData; onOpenWorkflow?: () => void }) {
  const steps = data.flow?.steps ?? [];
  const whoName = (r: ReviewStep['review']) =>
    ({
      any: L('人或 AI', 'people or AI'),
      ai: L('只有 AI', 'AI only'),
      human: L('只有人', 'people only'),
      roles: L('角色 ', 'roles ') + (r.roles || []).join(L('、', ', ')),
      members: L('指定成員', 'chosen members'),
    })[r.who] || '';
  return (
    <>
      <div className="rv-flow-box" data-rv-flow-box>
        <b>
          {L(
            '要不要審、誰審、幾位：在流程的每個步驟設',
            'Whether to review, who reviews and how many: set on each step of the flow',
          )}
        </b>
        {steps.length ? (
          <ul className="rv-flow-steps">
            {steps.map(x => (
              <li key={x.stepId} data-rv-flow-step={x.stepId}>
                🔍 <b data-nt="">{x.name}</b>{' '}
                <span className="muted small">
                  {(steps.some(y => y.flowId !== x.flowId) ? `${x.flowName} · ` : '') +
                    whoName(x.review) +
                    ` · ${x.review.need}` +
                    L(' 位', '') +
                    (x.review.needHuman ? L('，至少 1 位是人', ', at least 1 person') : '')}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted small" data-rv-flow-none>
            {L('現在沒有步驟開審查：都不審。', 'No step needs review right now, so nothing is reviewed.')}
          </p>
        )}
        {onOpenWorkflow && (
          <button type="button" className="link" data-rv-to-flow onClick={onOpenWorkflow}>
            {L('到流程看 ›', 'Open the flow ›')}
          </button>
        )}
        <p className="muted small rv-flow-lock">
          🔒{' '}
          {L(
            '沒有步驟開審查時不審；提交要不要人同意，看流程的「提交」那一步。',
            'With no step set to review, nothing is reviewed. Whether a commit needs approval is set on the flow’s Commit step.',
          )}
        </p>
      </div>
      <div className="rv-moved" data-rv-moved>
        <b>{L('搬去流程了', 'Moved to the flow')}</b>
        <span className="muted small">
          {L(
            '哪些卡要審、誰可以審、要幾位通過、審查者要跟作者不同',
            'Which cards, eligible reviewers, required passes, how different',
          )}
        </span>
      </div>
    </>
  );
}

function useMembers(projectId: string, enabled: boolean) {
  return useQuery({
    queryKey: [...keys.projects(), projectId, 'review-members'],
    queryFn: () =>
      api<{ members: { participantId: string; name: string }[] }>(
        `/api/projects/${encodeURIComponent(projectId)}/members`,
      ),
    enabled,
  }).data?.members;
}

function ReviewReadOnly({ data, projectId, onOpenWorkflow }: ViewProps) {
  const s = data.settings;
  const members = useMembers(projectId, s.who === 'members');
  const yes = (value: boolean) => L(value ? '是' : '否', value ? 'Yes' : 'No');
  const shared: [string, string][] = [
    [L('作者的負責人不能審', 'Exclude author’s owner'), yes(s.notOwner)],
    [L('本機補傳', 'Local fallback'), yes(s.localFallback)],
    [L('送審附 diff', 'Include a diff'), yes(s.diffUpload)],
    [L('人審通過時', 'When a human passes the review'), labelOf(HUMAN_PASS, s.humanPass)],
  ];
  const audience =
    s.who === 'roles'
      ? s.roles.join(L('、', ', '))
      : s.who === 'members'
        ? s.members
            .map(id => members?.find(m => m.participantId === id)?.name)
            .filter(Boolean)
            .join(L('、', ', '))
        : labelOf(WHO, s.who);
  const rows: [string, string][] = data.flow
    ? shared
    : [
        [L('哪些卡要審', 'Cards to review'), labelOf(CARDS, s.cards)],
        ...(s.cards === 'off'
          ? []
          : ([
              [L('誰可以審', 'Eligible reviewers'), audience],
              [L('要幾位通過', 'Required approvals'), String(s.need)],
              [L('至少一位是人', 'Require a human'), yes(s.needHuman)],
              [L('審查者要跟作者不同', 'Reviewer diversity'), labelOf(DIFFER, s.differ)],
              ...shared,
            ] as [string, string][])),
      ];
  return (
    <div className="rv-set">
      {data.flow && <FlowBox data={data} onOpenWorkflow={onOpenWorkflow} />}
      {rows.map(([label, value]) => (
        <div key={label} className="settings-detail">
          <b>{label}</b>
          <span>{value || '—'}</span>
        </div>
      ))}
    </div>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="rv-row">
      <div className="rv-row-l">
        <b>{label}</b>
      </div>
      <div className="rv-row-r">
        {children}
        {hint && <p className="muted small">{hint}</p>}
      </div>
    </div>
  );
}

function Seg<V extends string | number>({
  name,
  label,
  options,
  value,
  onPick,
}: {
  name: string;
  label: string;
  options: Option<V>[];
  value: V | string;
  onPick: (value: V) => void;
}) {
  return (
    <div className="seg-scope rv-seg" role="radiogroup" aria-label={label}>
      {options.map(([v, text]) => (
        <button
          key={v}
          type="button"
          role="radio"
          data-rv-set={name}
          data-v={JSON.stringify(v)}
          aria-checked={value === v}
          onClick={() => onPick(v)}
        >
          {t(text)}
        </button>
      ))}
    </div>
  );
}

function OptionList({
  name,
  label,
  options,
  value,
  onPick,
}: {
  name: string;
  label: string;
  options: [string, string, string][];
  value: string;
  onPick: (value: string) => void;
}) {
  return (
    <div className="rv-differ" role="radiogroup" aria-label={label}>
      {options.map(([v, title, desc]) => (
        <button
          key={v}
          type="button"
          role="radio"
          className="rv-opt"
          data-rv-set={name}
          data-v={JSON.stringify(v)}
          aria-checked={value === v}
          onClick={() => onPick(v)}
        >
          <span>
            <b>{t(title)}</b> <span className="muted small">{t(desc)}</span>
          </span>
        </button>
      ))}
    </div>
  );
}

function Switch({
  name,
  label,
  hint,
  checked,
  onChange,
}: {
  name: string;
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <>
      <div className="rv-sw-row">
        <button
          type="button"
          role="switch"
          className="rv-sw"
          data-rv-set={name}
          data-v={JSON.stringify(!checked)}
          aria-checked={checked}
          aria-label={label}
          onClick={() => onChange(!checked)}
        />
        <span>{label}</span>
      </div>
      {hint && <p className="muted small">{hint}</p>}
    </>
  );
}

const LOCK_NOTE = '固定規則：審查者不能是作者，每個專案都一樣。';
const OWNER_HINT = '多人團隊用：小明的 AI 寫的，要小華或小華的 AI 審。';

function ReviewLog({ data }: { data: ReviewData }) {
  const log = data.log ?? [];
  if (!log.length) return null;
  return (
    <details className="ui-fold rv-fold rv-log" data-rv-log-fold>
      <summary>
        <span>{t('審查紀錄')}</span>
        <span className="muted small">{data.flow ? log.length : t(`${log.length} 筆`)}</span>
      </summary>
      <div className="rv-fold-body">
        <ul>
          {log.map((l, i) => (
            <li key={i}>
              {mcTime(l.at)} · {l.byName}
              {/^把/.test(l.text) ? ' ' : '：'}
              {t(l.text)}
            </li>
          ))}
        </ul>
      </div>
    </details>
  );
}

function summary(s: Settings, flow: ReviewData['flow']): ReactNode {
  const en = lang() === 'en';
  if (flow) {
    const n = flow.steps.length;
    return (
      <>
        {L('目前：', 'Now: ')}
        <b>
          {n
            ? L(`${n} 個步驟要審`, `${n} step${n === 1 ? '' : 's'} need review`)
            : L('沒有步驟要審', 'no step needs review')}
        </b>
        {L('（在流程設）', ' (set in the flow)')}
      </>
    );
  }
  if (s.cards === 'off')
    return (
      <>
        {L('目前：', 'Now: ')}
        <b>{L('不審', 'no review')}</b>
        {L('（預設不審，不會多花 token）', ' (default; costs no extra tokens)')}
      </>
    );
  const plural = s.need !== 1;
  const whoZh =
    { any: '人或 AI', ai: 'AI', human: '人', roles: '指定角色', members: '指定成員' }[s.who] || '人或 AI';
  const whoEn = {
    any: plural ? 'people or AIs' : 'person or AI',
    ai: plural ? 'AIs' : 'AI',
    human: plural ? 'people' : 'person',
    roles: 'from selected roles',
    members: 'from selected members',
  }[s.who];
  const human = s.need === 2 && s.needHuman;
  const diversity =
    { any: '審查者不是作者就好', model: '審查者要不同模型', vendor: '審查者要不同家' }[s.differ] ||
    '審查者不是作者就好';
  const diversityEn = {
    any: 'reviewer: anyone but the author',
    model: 'reviewer on a different model',
    vendor: 'reviewer from a different vendor',
  }[s.differ];
  return (
    <>
      {en ? 'Now: ' : '目前：'}
      <b>
        {en
          ? s.cards === 'code'
            ? 'code cards only'
            : 'all cards'
          : s.cards === 'code'
            ? '只審程式卡'
            : '審全部的卡'}
      </b>
      {' · '}
      <b>
        {en
          ? `${s.need} ${whoEn}${human ? ', at least 1 person' : ''}`
          : `${s.need} 位${whoZh}${whoZh.endsWith('AI') ? ' ' : ''}通過${human ? '，至少 1 位是人' : ''}`}
      </b>
      {' · '}
      <b>{en ? diversityEn : diversity}</b>
    </>
  );
}

function ReviewForm({
  data,
  projectId,
  path,
  onOpenWorkflow,
  onSaved,
}: ViewProps & { path: string; onSaved: () => Promise<void> }) {
  const [draft, setDraft] = useState<Settings>(() => ({ ...data.settings }));
  const [roles, setRoles] = useState(() => data.settings.roles.join('、'));
  const [pickOpen, setPickOpen] = useState(['roles', 'members'].includes(data.settings.who));
  const [diffHelp, setDiffHelp] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const members = useMembers(projectId, true);

  const next: Settings = { ...draft, roles: parseRoles(roles) };
  const dirty = JSON.stringify(next) !== JSON.stringify(data.settings);
  const set = <K extends keyof Settings>(key: K, value: Settings[K]) =>
    setDraft(d => ({
      ...d,
      [key]: value,
      ...(key === 'need' && value !== 2 ? { needHuman: false } : {}),
    }));

  function pickWho(who: string) {
    set('who', who);
    setPickOpen(who === 'roles' || who === 'members');
  }

  async function save() {
    setSaving(true);
    setError('');
    try {
      // 開了流程只存共用設定
      const body: Record<string, unknown> = data.flow
        ? Object.fromEntries((data.sharedKeys ?? []).map(k => [k, next[k]]))
        : { ...next };
      if (data.contentFromFlow) delete body.diffUpload; // 這項由流程設定的程式庫決定，不從這裡存
      await api(path, { method: 'PUT', body });
      await onSaved();
      const scope = next.cards === 'code' ? '只有程式卡' : '全部的卡';
      toast(
        data.flow
          ? L('已存審查共用設定', 'Shared review settings saved')
          : next.cards === 'off'
            ? t('已存：不審')
            : t(`已存：${scope}要 ${next.need} 位審查通過`),
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  const memberNames = (members ?? []).filter(m => draft.members.includes(m.participantId)).map(m => m.name);
  const picked = draft.who === 'roles' ? next.roles : draft.who === 'members' ? memberNames : null;
  const pickLabel = picked
    ? L(
        `已指定：${picked.length ? picked.join('、') : '未選'} ✎`,
        `Picked: ${picked.length ? picked.join(', ') : 'None'} ✎`,
      )
    : L('指定角色或成員…', 'Pick roles or members…');
  const on = draft.cards !== 'off';
  const lock = <p className="rv-lock">🔒 {t(LOCK_NOTE)}</p>;
  const fallback = (
    <Switch
      name="localFallback"
      label={t('允許 Git 主機找不到版本時由送審工具補傳')}
      checked={draft.localFallback}
      onChange={v => set('localFallback', v)}
    />
  );
  const humanPass = (
    <Row label={t('人審通過時')}>
      <OptionList
        name="humanPass"
        label={t('人審通過時')}
        options={HUMAN_PASS}
        value={draft.humanPass}
        onPick={v => set('humanPass', v)}
      />
    </Row>
  );
  const notOwner = (
    <Row label={t('作者的負責人')}>
      <Switch
        name="notOwner"
        label={t('不能審自己 AI 寫的')}
        hint={t(OWNER_HINT)}
        checked={draft.notOwner}
        onChange={v => set('notOwner', v)}
      />
    </Row>
  );

  return (
    <div className="settings-editor">
      <div className="modal-body">
        <div className="rv-now">{summary(next, data.flow)}</div>
        <div className="rv-set">
          {data.flow ? (
            <>
              <FlowBox data={data} onOpenWorkflow={onOpenWorkflow} />
              <div className="rv-grp-h">{L('共用設定', 'Shared settings')}</div>
              {notOwner}
              {lock}
              <Row label={t('本機補傳')}>{fallback}</Row>
              <Row label={t('送審附 diff')}>
                {data.contentFromFlow ? (
                  <ContentFromFlow data={data} onOpenWorkflow={onOpenWorkflow} />
                ) : (
                  <Switch
                    name="diffUpload"
                    label={t('允許送審時附 diff 檔')}
                    checked={draft.diffUpload}
                    onChange={v => set('diffUpload', v)}
                  />
                )}
              </Row>
              {humanPass}
            </>
          ) : (
            <>
              <div className="rv-grp-h">{t('審哪些卡')}</div>
              <Row
                label={t('哪些卡要審')}
                hint={
                  on
                    ? t('程式卡：有附 commit、分支、diff，或有人請同意 commit 的卡。')
                    : t('預設不審，不會多花 token。')
                }
              >
                <Seg
                  name="cards"
                  label="cards"
                  options={CARDS}
                  value={draft.cards}
                  onPick={v => set('cards', v)}
                />
              </Row>
              {on && (
                <>
                  <div className="rv-grp-h">{t('誰來審')}</div>
                  <Row label={t('誰可以審')}>
                    <div className="rv-who-bar">
                      <Seg name="who" label="who" options={WHO} value={draft.who} onPick={pickWho} />
                      <button
                        type="button"
                        className="link rv-pick-link"
                        data-rv-pick
                        onClick={() => setPickOpen(o => !o)}
                      >
                        {pickLabel}
                      </button>
                    </div>
                    {pickOpen && (
                      <div className="rv-pick-box">
                        <Seg
                          name="who"
                          label="whoPick"
                          options={WHO_PICK}
                          value={draft.who}
                          onPick={pickWho}
                        />
                        {draft.who === 'roles' ? (
                          <input
                            className="rv-roles"
                            data-rv-roles
                            maxLength={200}
                            placeholder={t('角色，用頓號分開，例如 程式開發、使用體驗')}
                            value={roles}
                            onChange={e => setRoles(e.target.value)}
                          />
                        ) : draft.who === 'members' ? (
                          <div className="rv-members">
                            {(members ?? []).map(m => (
                              <label key={m.participantId} className="rv-check">
                                <input
                                  type="checkbox"
                                  data-rv-member={m.participantId}
                                  checked={draft.members.includes(m.participantId)}
                                  onChange={e =>
                                    set(
                                      'members',
                                      e.target.checked
                                        ? [...draft.members, m.participantId]
                                        : draft.members.filter(id => id !== m.participantId),
                                    )
                                  }
                                />{' '}
                                {m.name}
                              </label>
                            ))}
                          </div>
                        ) : (
                          <p className="muted small">{t('點上方「指定角色」或「指定成員」來挑選。')}</p>
                        )}
                      </div>
                    )}
                  </Row>
                  <Row
                    label={t('要幾位通過')}
                    hint={draft.need === 2 ? '' : t('選 2 位時，可以要求至少一位是人。')}
                  >
                    <Seg
                      name="need"
                      label="need"
                      options={NEED}
                      value={draft.need}
                      onPick={v => set('need', v)}
                    />
                    {draft.need === 2 && (
                      <div className="rv-sub-sw">
                        <Switch
                          name="needHuman"
                          label={t('至少一位是人')}
                          hint={t('2 位裡要有 1 位是人。')}
                          checked={draft.needHuman}
                          onChange={v => set('needHuman', v)}
                        />
                      </div>
                    )}
                  </Row>
                  <Row label={t('審查者要跟作者不同')}>
                    <OptionList
                      name="differ"
                      label={t('審查者要跟作者不同')}
                      options={DIFFER}
                      value={draft.differ}
                      onPick={v => set('differ', v)}
                    />
                  </Row>
                  {notOwner}
                  {lock}
                  <div className="rv-grp-h">{t('送審與通過')}</div>
                  <Row label={t('本機補傳')}>{fallback}</Row>
                  <Row label={t('送審附 diff')}>
                    {data.contentFromFlow ? (
                      <ContentFromFlow data={data} onOpenWorkflow={onOpenWorkflow} />
                    ) : (
                      <>
                        <Switch
                          name="diffUpload"
                          label={t('允許送審時附 diff 檔')}
                          checked={draft.diffUpload}
                          onChange={v => set('diffUpload', v)}
                        />
                        <p className="muted small">
                          {t('關閉時審查者自己到 git 看版本，打開後 diff 存在專案文件。')}
                          <button
                            type="button"
                            className="link rv-pick-link"
                            data-rv-diff-help
                            onClick={() => setDiffHelp(v => !v)}
                          >
                            {t('說明')}
                          </button>
                        </p>
                        {diffHelp && (
                          <p className="muted small rv-diff-more">
                            {t(
                              `${t(data.diffUploadDefault ? '關閉' : '關閉（預設）')}：審查者自己到 git 看這個版本；專案有設程式庫的話，卡片上有「比較」連結。`,
                            )}
                            <br />
                            {t(
                              `${t(data.diffUploadDefault ? '打開（預設）' : '打開')}：只有送審能附 diff，存在專案文件、不會自動刪除。其他地方照樣不能上傳程式。`,
                            )}
                            <br />
                            {t('改這項會記在審查紀錄。')}
                          </p>
                        )}
                      </>
                    )}
                  </Row>
                  {humanPass}
                  <EligibleFold differ={draft.differ} eligible={data.eligible ?? []} ais={data.ais ?? []} />
                </>
              )}
            </>
          )}
          <ReviewLog data={data} />
        </div>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </div>
      {dirty && (
        <div className="settings-editor-actions">
          <button
            type="button"
            className="btn"
            disabled={saving}
            onClick={() => {
              setDraft({ ...data.settings });
              setRoles(data.settings.roles.join('、'));
            }}
          >
            {t('取消')}
          </button>
          <button
            type="button"
            className="btn primary"
            data-settings-save=""
            disabled={saving}
            onClick={() => void save()}
          >
            {saving ? t('儲存中…') : t('儲存')}
          </button>
        </div>
      )}
    </div>
  );
}
