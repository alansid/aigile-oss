// 個人設定 › 帳號密碼（舊版 initPwdSettings）：第一次設定、改帳號／密碼、忘記目前密碼（只給裝置登入）
import { useEffect, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../../shared/api/api';
import { useProjects } from '../../../shared/api/queries';
import type { Me } from '../../../shared/api/types';
import { L, t } from '../../../shared/i18n';
import { confirmDialog } from '../../../shared/ui/confirm';
import { toast } from '../../../shared/ui/toast';
import { credentialError } from '../logic';
import { isAdminOf } from '../../../shared/permissions/members';

interface Credential {
  set: boolean;
  username?: string;
  updatedAt?: string;
  loggedOut?: number;
}

const KEY = ['my-password'] as const;

function shortDate(iso = '') {
  const d = new Date(iso);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}/${d.getDate()} ${two(d.getHours())}:${two(d.getMinutes())}`;
}

const errorText = {
  username: () =>
    L('帳號需為 4～30 字，只能用英文、數字、. _ -', 'Use 4–30 letters, digits, or . _ - for the username'),
  short: () => L('密碼至少 8 碼', 'The password needs at least 8 characters'),
  mismatch: () => L('兩次輸入的密碼不一樣', 'The two passwords don’t match'),
};

export function PasswordSettings(props: { me: Me; onDirtyChange?: (dirty: boolean) => void }) {
  const { me } = props;
  const { data, error } = useQuery({ queryKey: KEY, queryFn: () => api<Credential>('/api/me/password') });
  return (
    <div className="field pwd-set" id="pwd-set">
      <span className="field-label" id="pwd-set-h">
        {L('帳號密碼', 'Username and password')}
      </span>
      {error && <p className="error">{error.message}</p>}
      {!data && !error && <span className="muted small">{t('載入中…')}</span>}
      {data && <PasswordForm me={me} cred={data} onDirtyChange={props.onDirtyChange} />}
    </div>
  );
}

function PasswordForm(props: { me: Me; cred: Credential; onDirtyChange?: (dirty: boolean) => void }) {
  const { me, cred, onDirtyChange } = props;
  const qc = useQueryClient();
  const projects = useProjects().data;
  const [username, setUsername] = useState(cred.username ?? '');
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [forgotOn, setForgot] = useState(false);
  const [problem, setProblem] = useState('');
  const [saved, setSaved] = useState('');
  const [busy, setBusy] = useState(false);

  const forgot = forgotOn && cred.set;
  const dirty = !!(current || password || again) || username.trim() !== (cred.username ?? '');
  useEffect(() => onDirtyChange?.(dirty), [dirty, onDirtyChange]);
  const device = me.authKind === 'device';
  const isAdmin = isAdminOf(projects, me.participantId);

  function switchMode(on: boolean) {
    setForgot(on);
    setUsername(cred.username ?? username);
    setCurrent('');
    setPassword('');
    setAgain('');
  }

  async function send(path: string, method: string, body: object, done: (r: Credential) => string) {
    setBusy(true);
    try {
      const r = await api<Credential>(path, { method, body });
      setForgot(false);
      setCurrent('');
      setPassword('');
      setAgain('');
      setUsername(r.username ?? '');
      setSaved(done(r));
      qc.setQueryData(KEY, r);
    } catch (err) {
      setProblem((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setProblem('');
    const name = username.trim();
    const needPassword = !!password || !cred.set || forgot;
    const bad = credentialError(name, needPassword ? password : null, again);
    if (bad) return setProblem(errorText[bad]());
    if (forgot) return resetPassword();
    if (cred.set && !current) return setProblem(L('請先填目前密碼', 'Enter your current password first'));
    const body = {
      username: name,
      ...(cred.set ? { currentPassword: current } : {}),
      ...(password ? { newPassword: password, newPasswordAgain: again } : {}),
    };
    await send('/api/me/password', 'PUT', body, r => {
      toast(
        cred.set ? L('已儲存帳號密碼', 'Credentials saved') : L('已設定帳號密碼', 'Password sign-in set up'),
      );
      const others = r.loggedOut
        ? L(
            `另外 ${r.loggedOut} 台用帳號密碼登入的裝置已登出。`,
            ` ${r.loggedOut} other password sign-ins were signed out.`,
          )
        : '';
      return L('已儲存。建議存到密碼管理器。', 'Saved. Keep it in a password manager.') + others;
    });
  }

  // 不驗舊密碼，其他裝置全部登出
  async function resetPassword() {
    const ok = await confirmDialog({
      title: L('不用目前密碼，直接設新密碼？', 'Set a new password without the current one?'),
      confirmText: L('設新密碼', 'Set new password'),
      danger: true,
      message: (
        <ul className="confirm-list">
          <li>
            {L(
              '你其他所有裝置（包括配對、登入碼登入的）都會登出，要用新密碼重新登入；這台不會登出。',
              'All your other devices (including paired and login-code sign-ins) are signed out and need the new password; this one stays signed in.',
            )}
          </li>
          <li>{L('舊的登入碼會失效。', 'Your old login code stops working.')}</li>
          <li>{L('這件事會記在安全通知裡。', 'This is recorded in your security notices.')}</li>
        </ul>
      ),
    });
    if (!ok) return;
    const body = { newPassword: password, newPasswordAgain: again };
    await send('/api/me/password/forgot', 'POST', body, r => {
      toast(L('已設新密碼', 'New password set'));
      const others = r.loggedOut
        ? L(`另外 ${r.loggedOut} 台裝置已登出。`, ` ${r.loggedOut} other devices were signed out.`)
        : '';
      return (
        L('已設新密碼。建議存到密碼管理器。', 'New password set. Keep it in a password manager.') + others
      );
    });
  }

  return (
    <>
      <div className="pwd-status" id="pwd-status" role="status">
        {cred.set ? (
          <div className="ok-box">
            {L('已設定 · 帳號', 'Set up · username')} <b>{cred.username}</b> · {L('上次修改', 'last changed')}{' '}
            {shortDate(cred.updatedAt)}
          </div>
        ) : (
          <p className="muted small">
            {L(
              '還沒設定。設了以後換裝置、清掉瀏覽器也能自己登入。',
              'Not set up yet. Once set, you can sign in yourself on a new device or a cleared browser.',
            )}
          </p>
        )}
        {saved && <p className="ok-text small pwd-saved">{saved}</p>}
      </div>
      <form id="pwd-set-form" className="stack" aria-labelledby="pwd-set-h" onSubmit={e => void submit(e)}>
        <label>
          {L('帳號', 'Username')}
          <input
            name="username"
            required
            maxLength={30}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            disabled={forgot}
            value={username}
            onChange={e => setUsername(e.target.value)}
          />
          <span className="field-hint" id="pwd-user-hint">
            {forgot
              ? L('這個模式只能改密碼', 'Only the password can be changed here')
              : L(
                  '4～30 字，英文、數字、. _ -；不分大小寫',
                  '4–30 letters, digits, . _ -; not case sensitive',
                )}
          </span>
        </label>
        {cred.set && !forgot && (
          <label id="pwd-cur-l">
            {L('目前密碼', 'Current password')}
            <input
              name="current"
              type="password"
              maxLength={128}
              autoComplete="current-password"
              value={current}
              onChange={e => setCurrent(e.target.value)}
            />
            <span className="field-hint">{L('改帳號或密碼都要先填', 'Required to change either one')}</span>
          </label>
        )}
        {cred.set && !forgot && device && (
          <p className="pwd-forgot-row" id="pwd-forgot-row">
            <button type="button" className="link small" id="pwd-forgot-cur" onClick={() => switchMode(true)}>
              {L('忘記目前密碼？', 'Forgot current password?')}
            </button>
          </p>
        )}
        {forgot && (
          <p className="pwd-forgot-on muted small" id="pwd-forgot-on">
            {L(
              '不用填目前密碼，直接設新的；存好後你其他的裝置都會登出。',
              'No current password needed. Once saved, your other devices are signed out.',
            )}
            <button
              type="button"
              className="link small"
              id="pwd-forgot-back"
              onClick={() => switchMode(false)}
            >
              {L('我記得，改填目前密碼', 'I remember it; enter the current password')}
            </button>
          </p>
        )}
        <label>
          {L('新密碼', 'New password')}
          <input
            name="newPassword"
            type="password"
            maxLength={128}
            autoComplete="new-password"
            required={!cred.set || forgot}
            autoFocus={forgot}
            key={forgot ? 'forgot' : 'normal'}
            value={password}
            onChange={e => setPassword(e.target.value)}
          />
          <span className="field-hint" id="pwd-new-hint">
            {cred.set && !forgot
              ? L(
                  '至少 8 碼；只改帳號可以留白',
                  'At least 8 characters; leave blank to change only the username',
                )
              : L('至少 8 碼', 'At least 8 characters')}
          </span>
        </label>
        <label>
          {L('再輸入一次', 'Confirm password')}
          <input
            name="again"
            type="password"
            maxLength={128}
            autoComplete="new-password"
            value={again}
            onChange={e => setAgain(e.target.value)}
          />
        </label>
        <p className="error" id="pwd-set-err" role="alert">
          {problem}
        </p>
        <div>
          <button className="btn primary small" type="submit" disabled={busy}>
            {forgot ? L('設新密碼', 'Set new password') : t('儲存')}
          </button>
        </div>
        <p className="muted small" id="pwd-forgot">
          {cred.set && device && (
            <span>
              {L(
                '忘了目前密碼：在這台按上面的「忘記目前密碼？」直接設新的。',
                'Forgot your current password? On this device, use “Forgot current password?” above to set a new one.',
              )}
            </span>
          )}{' '}
          <span>
            {isAdmin
              ? L(
                  '完全登不進來時，要請有主機權限的人用救援指令（npm run admin-rescue）。',
                  "If you can't sign in at all, someone with host access has to run the rescue command (npm run admin-rescue).",
                )
              : L(
                  `完全登不進來時，請管理員（${projects?.adminName || '管理員'}）在「管理員設定」按「重設登入」。`,
                  `If you can't sign in at all, ask the admin (${projects?.adminName || 'admin'}) to use “Reset sign-in” in Admin settings.`,
                )}
          </span>
        </p>
      </form>
    </>
  );
}
