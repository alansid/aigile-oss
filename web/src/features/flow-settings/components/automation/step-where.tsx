// 對話框第二步「連到哪裡」：網址（或範本格子）、驗證方式、其他標頭、測試
import { useRef, useState } from 'react';
import { L } from '../../../../shared/i18n';
import { copyText } from '../../../../shared/ui/copy';
import { Select } from '../../../../shared/ui/select';
import { toast } from '../../../../shared/ui/toast';
import { isSecretSlot, moved, slotUrl, slotsOf, type ConnForm, type FormErrors } from './connection-form';
import { XIcon } from './icons';
import { authText, hostOf, isHttp, keptNote, purposeText, shownUrl } from './labels';
import { TestBox } from './sent-request';
import type { AuthType, FlowConnection, FlowTemplate, TestResult } from './types';

interface Props {
  form: ConnForm;
  conn: FlowConnection | null;
  upgrade: FlowTemplate | null;
  errors: FormErrors;
  tested: TestResult | null;
  testing: boolean;
  canTest: boolean;
  patch: (next: Partial<ConnForm>, clear?: string) => void;
  onTest: () => void;
}

export const FieldError = ({ text }: { text?: string }) =>
  text ? (
    <p className="error" role="alert">
      {text}
    </p>
  ) : null;

const secretLabel = (type: AuthType) =>
  type === 'bearer'
    ? L('金鑰（送 Authorization: Bearer）', 'Key (sent as Authorization: Bearer)')
    : type === 'basic'
      ? L('密碼', 'Password')
      : type === 'header'
        ? L('值', 'Value')
        : L(
            '簽章密碼（用 SHA-256 簽，放在 X-Aigile-Signature）',
            'Signing secret (SHA-256, sent in X-Aigile-Signature)',
          );

export function StepWhere(props: Props) {
  const { form: f, conn, upgrade, errors, tested, testing, canTest, patch, onTest } = props;
  const a = f.auth;
  const locked = f.chosen ?? conn?.template ?? null;
  const kindLocked = !!locked?.kind && locked.kind !== 'any';
  const authLocked = !!locked?.auth && locked.auth !== 'any';
  const AUTH = authText();
  const hostMoved = moved(f, conn);
  const keep =
    conn && conn.auth?.type === a.type && conn.auth?.hasSecret && !hostMoved
      ? L('不改就留空', 'Leave blank to keep')
      : '';
  const setAuth = (next: Partial<ConnForm['auth']>, clear?: string) =>
    patch({ auth: { ...a, ...next } }, clear);
  const [shown, setShown] = useState(false);
  const secretRef = useRef<HTMLInputElement>(null);

  function setUrl(url: string) {
    const next: Partial<ConnForm> = { url };
    if (!f.nameTouched) next.name = hostOf(url);
    if (moved({ ...f, url }, conn)) {
      next.auth = { ...a, secret: '' };
      next.headers = f.headers.map(h => ({ ...h, value: '' }));
    }
    patch(next, 'url');
  }

  async function generate() {
    const r = new Uint8Array(24);
    crypto.getRandomValues(r);
    const secret = [...r].map(x => x.toString(16).padStart(2, '0')).join('');
    setAuth({ secret });
    setShown(true);
    setTimeout(() => secretRef.current?.select());
    if (await copyText(secret))
      toast(L('已產生並複製，只顯示這一次', 'Generated and copied; shown only now'));
  }

  return (
    <>
      {upgrade && conn?.template && (
        <>
          <p className="fa-warn">
            {L(
              `範本第 ${conn.template.revision} 版 → 第 ${upgrade.revision} 版。測試成功後才能換新版。`,
              `Template v${conn.template.revision} → v${upgrade.revision}. Test before switching.`,
            )}
          </p>
          <div className="fa-pv">
            <b>{L('原範本 → 新範本', 'Old template → New template')}</b>
            <pre data-nt="">
              {[conn.template, upgrade]
                .map(x => [x.url, AUTH[x.auth] ?? x.auth, JSON.stringify(x.body)].join('\n'))
                .join('\n→\n')}
            </pre>
          </div>
        </>
      )}
      {f.chosen && !kindLocked && (
        <label>
          {L('用途', 'Purpose')}
          <Select
            label={L('用途', 'Purpose')}
            value={f.kind}
            options={(['notify', 'act'] as const).map(k => ({ value: k, label: purposeText(k), keep: true }))}
            onChange={v => patch({ kind: v as ConnForm['kind'] })}
          />
        </label>
      )}
      <div className="field">
        {f.chosen?.url ? (
          <>
            {slotsOf(f).map(k => (
              <label key={k}>
                <span data-nt="">{k}</span>
                <input
                  type={isSecretSlot(k) ? 'password' : 'text'}
                  autoComplete="off"
                  maxLength={500}
                  data-fa-slot={k}
                  value={f.values[k] ?? ''}
                  onChange={e => patch({ values: { ...f.values, [k]: e.target.value } })}
                />
              </label>
            ))}
            <label>
              {L('網址（範本固定）', 'URL (set by template)')}
              <input data-fa-url-preview="" readOnly value={slotUrl(f)} />
            </label>
          </>
        ) : conn?.template?.url ? (
          <p className="muted small">
            {L(`網址由範本固定：${conn.host}`, `Host is set by the template: ${conn.host}`)}
          </p>
        ) : (
          <label>
            {L('網址', 'URL')}
            <input
              data-ff="url"
              spellCheck={false}
              autoComplete="off"
              value={f.url}
              placeholder={
                conn
                  ? L(`現在連到 ${shownUrl(conn)}；不改就留空`, `Now ${shownUrl(conn)}; leave blank to keep`)
                  : 'https://'
              }
              aria-invalid={!!errors.url}
              onChange={e => setUrl(e.target.value)}
            />
          </label>
        )}
        {conn && (
          <p className="muted small" data-fa-url-kept="">
            {keptNote()}
          </p>
        )}
        <FieldError text={errors.url} />
        {isHttp(f.url) && (
          <p className="fa-plain">
            {L(
              'http 沒有加密：內容和金鑰會被看到。存之前會再確認一次。',
              'http is not encrypted: content and keys can be seen. You will confirm before saving.',
            )}
          </p>
        )}
      </div>
      {hostMoved && (
        <p className="fa-warn" role="status">
          {L(
            `主機換成 ${hostOf(f.url)}：金鑰和其他標頭要重填，舊的不會帶過去。`,
            `Host changed to ${hostOf(f.url)}: re-enter the key and headers; the old ones will not be sent there.`,
          )}
        </p>
      )}
      <div className="field">
        <span className="fa-lbl">{L('驗證方式', 'Authentication')}</span>
        {authLocked ? (
          <span className="muted small">{AUTH[a.type]}</span>
        ) : (
          <div className="fa-seg" role="radiogroup">
            {(Object.keys(AUTH) as AuthType[]).map(k => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={a.type === k}
                data-fa-auth={k}
                onClick={() => {
                  setShown(false);
                  setAuth({ type: k, secret: '' }, 'secret');
                }}
              >
                {AUTH[k]}
              </button>
            ))}
          </div>
        )}
      </div>
      {a.type === 'basic' && (
        <>
          <label>
            {L('帳號', 'User')}
            <input
              data-ff="user"
              autoComplete="off"
              value={a.user}
              onChange={e => setAuth({ user: e.target.value })}
            />
          </label>
          <FieldError text={errors.user} />
        </>
      )}
      {a.type === 'header' && (
        <>
          <label>
            {L('標頭名稱', 'Header name')}
            <input
              data-ff="header"
              autoComplete="off"
              spellCheck={false}
              value={a.header}
              placeholder="X-Api-Key"
              readOnly={!!locked?.header}
              onChange={e => setAuth({ header: e.target.value })}
            />
          </label>
          <FieldError text={errors.header} />
        </>
      )}
      {a.type !== 'none' && (
        <>
          <label>
            {secretLabel(a.type)}
            <span className="pwd-wrap">
              <input
                ref={secretRef}
                data-ff="secret"
                type={shown ? 'text' : 'password'}
                autoComplete="new-password"
                value={a.secret}
                placeholder={keep}
                aria-invalid={!!errors.secret}
                onChange={e => setAuth({ secret: e.target.value })}
              />
              <button type="button" className="pwd-eye" onClick={() => setShown(!shown)}>
                {shown ? L('隱藏', 'Hide') : L('顯示', 'Show')}
              </button>
            </span>
          </label>
          <FieldError text={errors.secret} />
        </>
      )}
      {a.type === 'hmac' && (
        <>
          <button type="button" className="btn small" data-fa="gen" onClick={() => void generate()}>
            {L('幫我產生一組', 'Generate one')}
          </button>
          <p className="muted small">
            {L(
              '產生的只顯示這一次，請複製到對方的設定。',
              'It is shown only now; copy it to the other side.',
            )}
          </p>
        </>
      )}
      <MoreSettings form={f} conn={conn} errors={errors} patch={patch} />
      <div className="fa-testrow">
        <button
          type="button"
          className="btn small"
          data-fa="dtest"
          disabled={!canTest || testing}
          onClick={onTest}
        >
          {testing ? L('測試中…', 'Testing…') : L('送一則測試', 'Send a test')}
        </button>
      </div>
      <TestBox result={tested} />
    </>
  );
}

function MoreSettings(props: Pick<Props, 'form' | 'conn' | 'errors' | 'patch'>) {
  const { form: f, conn, errors, patch } = props;
  const [open, setOpen] = useState(f.method !== 'POST' || f.headers.length > 0);
  const set = (i: number, part: 'name' | 'value', value: string) =>
    patch({ headers: f.headers.map((h, j) => (j === i ? { ...h, [part]: value } : h)) });
  const kept = (name: string) => !!conn && !moved(f, conn) && !!conn.headers?.some(h => h.name === name);
  return (
    <details className="fa-more" open={open} onToggle={e => setOpen(e.currentTarget.open)}>
      <summary>{L('更多設定', 'More settings')}</summary>
      <label>
        {L('方法', 'Method')}
        <Select
          label={L('方法', 'Method')}
          value={f.method}
          options={['POST', 'PUT', 'PATCH'].map(m => ({ value: m, label: m, keep: true }))}
          onChange={method => patch({ method })}
        />
      </label>
      <div className="fa-lbl">{L('其他標頭', 'More headers')}</div>
      {f.headers.map((h, i) => (
        <div key={i}>
          <div className="fa-hrow">
            <input
              data-fh={`${i}:name`}
              value={h.name}
              placeholder="X-Team"
              aria-label={L('標頭名稱', 'Header name')}
              onChange={e => set(i, 'name', e.target.value)}
            />
            <input
              data-fh={`${i}:value`}
              value={h.value}
              placeholder={kept(h.name) ? L('不改就留空', 'Leave blank to keep') : L('值', 'Value')}
              aria-label={L('值', 'Value')}
              onChange={e => set(i, 'value', e.target.value)}
            />
            <button
              type="button"
              className="ic"
              aria-label={L('刪掉', 'Remove')}
              onClick={() => patch({ headers: f.headers.filter((_, j) => j !== i) }, 'headers')}
            >
              <XIcon />
            </button>
          </div>
          <FieldError text={errors[`h${i}`]} />
        </div>
      ))}
      <button
        type="button"
        className="btn small"
        data-fa="hadd"
        disabled={f.headers.length >= 10}
        onClick={() => patch({ headers: [...f.headers, { name: '', value: '' }] })}
      >
        {L('加一個標頭', 'Add a header')}
      </button>
      {f.headers.length >= 10 && <span className="muted small"> {L('最多 10 個', 'Up to 10')}</span>}
    </details>
  );
}
