// 點一列開右邊抽屜：送出紀錄／設定
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { L, t } from '../../../../shared/i18n';
import { Select } from '../../../../shared/ui/select';
import { DeliveryHistory } from './delivery-history';
import { LinkIcon, SendIcon, XIcon } from './icons';
import { authText, fieldText, keptNote, shownUrl, statusOf, usesOf, type Usage } from './labels';
import { TestBox } from './sent-request';
import type { FlowConnection, TestResult, UsageFlow } from './types';

export type DrawerTab = 'log' | 'set';

interface Props {
  project: string;
  conn: FlowConnection;
  flows: UsageFlow[];
  canManage: boolean;
  tab: DrawerTab;
  test: TestResult | undefined;
  testing: boolean;
  busy: boolean;
  onTab: (tab: DrawerTab) => void;
  onClose: () => void;
  onEdit: (step: 2 | 3 | 4) => void;
  onTest: () => void;
  onDelete: () => void;
  onPolicy: (patch: Record<string, unknown>) => void;
}

export function ConnectionDrawer(props: Props) {
  const { project, conn: c, flows, canManage } = props;
  const tab = canManage ? props.tab : 'log';
  const st = statusOf(c, canManage);
  const tabs: Array<[DrawerTab, string]> = [['log', L('送出紀錄', 'Sent')]];
  if (canManage) tabs.push(['set', L('設定', 'Settings')]);
  return (
    <aside className="fa-drawer" aria-label={c.name} data-fa-drawer={c.id}>
      <div className="dh">
        <span className="fa-ic">{c.kind === 'act' ? <SendIcon /> : <LinkIcon />}</span>
        <b className="fa-dname" data-nt="">
          {c.name}
        </b>
        <span className={`fa-st ${st.cls}`}>
          <span>{st.main}</span>
        </span>
        <button type="button" className="ic" data-fa="close" aria-label={t('關閉')} onClick={props.onClose}>
          <XIcon />
        </button>
      </div>
      <div className="fa-dtabs" role="tablist">
        {tabs.map(([k, name]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            data-fa-dtab={k}
            onClick={() => props.onTab(k)}
          >
            {name}
          </button>
        ))}
      </div>
      <div className="db">
        {tab === 'log' ? (
          <>
            {canManage && (
              <>
                <button
                  type="button"
                  className="btn small"
                  data-fa="test"
                  disabled={props.testing}
                  onClick={props.onTest}
                >
                  {props.testing ? L('測試中…', 'Testing…') : L('送一則測試', 'Send a test')}
                </button>
                <TestBox result={props.test} />
              </>
            )}
            <div className="fa-last">
              <span className="muted small">{L('最近一次', 'Last result')}</span>
              <div>
                {st.main}
                {st.sub && (
                  <>
                    {' · '}
                    <span data-nt="">{st.sub}</span>
                  </>
                )}
              </div>
            </div>
            {c.kind === 'act' && (
              <p className="muted small">
                {L(
                  '請它做事的要重跑，到卡片上那一步按「再跑一次」。',
                  'To run it again, press "Run again" on that step of the card.',
                )}
              </p>
            )}
            <DeliveryHistory project={project} connection={c.id} canManage={canManage} />
          </>
        ) : (
          <Settings {...props} uses={usesOf(c, flows)} />
        )}
      </div>
    </aside>
  );
}

function Settings(props: Props & { uses: Usage[] }) {
  const { project, conn: c, uses, busy, onEdit, onPolicy } = props;
  const a = c.auth ?? { type: 'none' as const };
  const row = (label: string, step: 2 | 3 | 4, value: ReactNode) => (
    <div className="fa-set">
      <div>
        <span className="muted small">{label}</span>
        <div>{value}</div>
      </div>
      <button type="button" className="btn small" data-fa-edit={step} onClick={() => onEdit(step)}>
        {L('改', 'Edit')}
      </button>
    </div>
  );
  const timeout = c.timeoutSec || 10;
  const more = c.headers?.length ?? 0;
  const where = (
    <>
      <span data-nt="">
        {c.method || 'POST'} {shownUrl(c)}
      </span>
      {` · ${authText()[a.type]}`}
      <span data-nt="">
        {a.user ? ` ${a.user}` : ''}
        {a.header ? ` ${a.header}` : ''}
        {a.hasSecret ? ` ••••${a.last4 || ''}` : ''}
      </span>
      {more > 0 && ` · ${L(`其他標頭 ${more} 個`, `${more} more headers`)}`}
      <div className="muted small" data-fa-url-kept="">
        {keptNote()}
      </div>
    </>
  );
  const workflowBase = `/p/${encodeURIComponent(project)}/settings/workflow`;
  const when = (
    <>
      {uses.length ? (
        <div className="fa-uses stack" data-fa-uses="">
          {uses.map((u, i) => (
            <div key={i} className="fa-use-row">
              <span>{u.full}</span>
              {u.flowId && u.stepId && (
                <Link
                  to={`${workflowBase}?flow=${encodeURIComponent(u.flowId)}&step=${encodeURIComponent(u.stepId)}`}
                  className="link small"
                  data-fa-goto-step={u.stepId}
                >
                  {L('到這一步 ›', 'Go to step ›')}
                </Link>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div>{L('還沒選', 'Nothing yet')}</div>
      )}
      {c.kind !== 'act' && (
        <div className="muted small" data-fa-nowhen={uses.length ? undefined : ''}>
          {uses.length
            ? L(
                '要新增或修改，到流程設定點那一步，在「通知」加。這裡和流程設定是同一份，改哪邊都一樣。',
                'To add or edit, open that step in Workflow settings under Notifications. Both views share the same configuration.',
              )
            : L(
                '現在不會送。按「改」在這裡勾，或到流程設定點那一步，在「通知」加。',
                'Nothing is sent yet. Press Edit to pick events here, or open a step in Workflow settings under Notifications.',
              )}{' '}
          <Link to={workflowBase} data-settings-section="workflow">
            {L('開啟流程設定 ›', 'Open workflow settings ›')}
          </Link>
        </div>
      )}
    </>
  );
  const content = !c.body ? (
    L('卡號、步驟、狀態（舊格式）', 'Card, step, status (old format)')
  ) : c.body.mode !== 'fields' ? (
    <code data-nt="">{c.body.text}</code>
  ) : (
    (c.body.fields ?? []).map(fieldText).join(L('、', ', '))
  );
  return (
    <>
      {row(L('連到哪裡', 'Where'), 2, where)}
      {row(c.kind === 'act' ? L('哪一步用它', 'Used by') : L('什麼時候送', 'Sends when'), 3, when)}
      {row(L('送什麼內容', 'Content'), 4, content)}
      <div className="fa-set">
        <div>
          <span className="muted small">{L('送不出去時', 'If it fails')}</span>
          <div>{L(`每次最多等 ${timeout} 秒`, `Wait up to ${timeout} seconds`)}</div>
        </div>
        <label>
          {L('等待秒數', 'Timeout')}{' '}
          <Select
            label={L('等待秒數', 'Timeout')}
            testId="fa-timeout"
            disabled={busy}
            value={String(timeout)}
            options={['5', '10'].map(n => ({ value: n, label: n, keep: true }))}
            onChange={v => onPolicy({ timeoutSec: Number(v) })}
          />
        </label>
        {c.kind !== 'act' && (
          <label>
            {L('再試次數', 'Retries')}{' '}
            <Select
              label={L('再試次數', 'Retries')}
              testId="fa-retry"
              disabled={busy}
              value={String(c.retry ?? 2)}
              options={['0', '1', '2', '3'].map(n => ({ value: n, label: n, keep: true }))}
              onChange={v => onPolicy({ retry: Number(v) })}
            />
          </label>
        )}
        <label className="chk">
          <input
            type="checkbox"
            data-fa-policy="autoPause"
            disabled={busy}
            checked={!!c.autoPause}
            onChange={e => onPolicy({ autoPause: e.target.checked })}
          />{' '}
          {L('連續失敗 3 筆時暫停', 'Pause after 3 consecutive failures')}
        </label>
      </div>
      <button type="button" className="btn small danger-outline" data-fa="del" onClick={props.onDelete}>
        {t('刪除')}
      </button>
    </>
  );
}
