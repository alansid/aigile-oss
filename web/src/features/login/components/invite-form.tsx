import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, ApiError } from '../../../shared/api/api';
import type { DeviceToken } from '../../../shared/api/types';
import { rememberDevice } from '../../../shared/auth/session';
import { store, sessionStore, TOKEN_KEY, WORKSPACE_KEY } from '../../../shared/auth/store';
import { t } from '../../../shared/i18n';
import { InviteCountdown, InviteHeader } from './invite-info';
import { useCredFields } from './use-cred-fields';
import type { Invite } from '../types';

function joinModes(invite: Invite): [string, string][] {
  const existing: [string, string] = ['existing', t('已有帳號登入')];
  if (invite.kind === 'directory') {
    const company: [string, string] = ['company', t('公司目錄登入')];
    return invite.directorySession ? [company, ['session', t('使用目前公司帳號')]] : [company];
  }
  if (invite.kind === 'rejoin') return [existing];
  const other = invite.kind !== 'reset' && invite.workspace?.id && invite.workspace.id !== 'default';
  const create: [string, string] = ['new', t('設定帳號密碼')];
  return other ? [create, existing] : [create];
}

interface Props {
  token: string;
  invite: Invite;
  onGone: () => void;
  onJoined: () => void;
}

export function InviteForm({ token, invite, onGone, onJoined }: Props) {
  const navigate = useNavigate();
  const cred = useCredFields('iv');
  const modes = joinModes(invite);
  const [mode, setMode] = useState(modes[0][0]);
  const [name, setName] = useState(invite.name ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const reset = invite.kind === 'reset';
  const existing = mode === 'company' || mode === 'existing';

  function credentials(data: FormData) {
    if (mode === 'new') return cred.values;
    if (mode === 'session') return { directorySession: true };
    return {
      username: String(data.get('accountName')).trim(),
      password: data.get('accountPassword'),
      ...(mode === 'existing' && { account: true }),
    };
  }
  async function join(data: FormData) {
    const body = { token, name: name.trim(), ...credentials(data) };
    const result = await api<DeviceToken>('/api/auth/invite', { method: 'POST', body });
    onJoined();
    if (result.workspace?.id) {
      sessionStore.set(WORKSPACE_KEY, result.workspace.id);
      store.set(TOKEN_KEY, result.token);
      location.replace('/hub');
      return;
    }
    rememberDevice(result.token);
    navigate('/', { replace: true });
  }
  function failed(err: ApiError) {
    setBusy(false);
    if (err.code === 'NAME_TAKEN' && err.suggestion) {
      setName(err.suggestion);
      setError(err.message);
    } else if (err.code === 'INVITE_INVALID') onGone();
    else if (!cred.serverError(err.field, err.message)) setError(err.message);
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError('');
    if (busy || (mode === 'new' && !cred.check())) return;
    setBusy(true);
    await join(new FormData(e.currentTarget)).catch(failed);
  }

  return (
    <>
      <InviteHeader invite={invite} />
      <form id="inv-form" className="join-pane" noValidate onSubmit={submit} data-testid="invite-form">
        <label>
          {t('你的名字')}
          <input
            name="name"
            value={name}
            onChange={e => setName(e.target.value)}
            maxLength={40}
            required
            autoComplete="nickname"
            readOnly={reset}
            data-testid="invite-name"
          />
        </label>
        <p className="muted small">
          {reset
            ? t('這是重設登入的連結：按「加入」後，這台裝置會以你原本的身分登入。')
            : t('確認名字沒錯就按「加入」，這台裝置會記住你。')}
        </p>
        <label hidden={modes.length === 1}>
          {t('加入方式')}
          <select value={mode} onChange={e => setMode(e.target.value)} data-testid="invite-mode">
            {modes.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {existing && (
          <fieldset>
            <legend>{mode === 'company' ? t('公司目錄登入') : t('已有帳號登入')}</legend>
            <label>
              {t('帳號')}
              <input name="accountName" autoComplete="username" />
            </label>
            <label>
              {t('密碼')}
              <input name="accountPassword" type="password" autoComplete="current-password" />
            </label>
          </fieldset>
        )}
        <fieldset className="inv-pwd" hidden={mode !== 'new'} disabled={mode !== 'new'}>
          <legend>{t('設帳號密碼')}</legend>
          <p className="muted small">
            {reset && t('設一組新的帳號密碼（原本有設的會換成這組），')}
            {t('之後換裝置、清掉瀏覽器都用這組登入。')}
          </p>
          {cred.fields}
        </fieldset>
        <p id="inv-error" className="error" role="alert">
          {error}
        </p>
        <button className="btn primary" type="submit" disabled={busy} data-testid="invite-submit">
          {t('加入')}
        </button>
      </form>
      <InviteCountdown expiresAt={invite.expiresAt ?? ''} onExpired={onGone} />
    </>
  );
}
