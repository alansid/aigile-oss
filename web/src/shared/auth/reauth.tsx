// 敏感操作要再驗證身分：api() 收到 REAUTH_REQUIRED 就跳這個框，通過後重送一次
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, ApiError, setApiHooks } from '../api/api';
import { L } from '../i18n';
import { Modal } from '../ui/modal';
import { useTurnstile } from './use-turnstile';

function ReauthDialog({ directory, done }: { directory: boolean; done: (ok: boolean) => void }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [siteKey, setSiteKey] = useState<string>();
  const password = useRef<HTMLInputElement>(null);
  const { shown, failed, box, token, mount, reset } = useTurnstile(siteKey);

  useEffect(() => void (siteKey && mount()), [siteKey, mount]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    const data = new FormData(event.currentTarget);
    const body: Record<string, string> = { password: password.current!.value };
    if (directory) body.username = String(data.get('username')).trim();
    if (token.current) body.turnstileToken = token.current;
    try {
      await api('/api/auth/reauth', { method: 'POST', body });
      done(true);
    } catch (e) {
      setError((e as Error).message);
      if (token.current) reset();
      if ((e as ApiError).captchaRequired && !siteKey) {
        const health = await api<{ turnstileSiteKey?: string }>('/api/health').catch(() => null);
        setSiteKey(health?.turnstileSiteKey);
      }
      password.current!.value = '';
      password.current!.focus();
      setBusy(false);
    }
  }

  return (
    <Modal
      title={L('再驗證身分', 'Verify your identity')}
      size="narrow"
      className="confirm-root"
      onClose={() => done(false)}
      foot={
        <>
          <button className="btn" type="button" onClick={() => done(false)}>
            {L('取消', 'Cancel')}
          </button>
          <button className="btn primary" type="submit" form="device-reauth" disabled={busy}>
            {L('驗證', 'Verify')}
          </button>
        </>
      }
    >
      <form className="stack" id="device-reauth" onSubmit={submit}>
        {directory && (
          <label>
            {L('公司登入名稱', 'Company sign-in name')}
            <input name="username" autoComplete="username" required autoFocus />
          </label>
        )}
        <label>
          {L('目前帳號的密碼', 'Current account password')}
          <input
            ref={password}
            required
            type="password"
            autoComplete="current-password"
            autoFocus={!directory}
          />
        </label>
        <div id="reauth-ts" hidden={!shown}>
          <div className="ts-widget" ref={box}>
            {failed}
          </div>
        </div>
        <p className="error" role="alert">
          {error}
        </p>
      </form>
    </Modal>
  );
}

/** 登入後掛一次。同時好幾個請求要驗證，只跳一個框 */
export function ReauthHost({ directory }: { directory: boolean }) {
  const [ask, setAsk] = useState<((ok: boolean) => void) | null>(null);
  useEffect(() => {
    let pending: Promise<boolean> | null = null;
    setApiHooks({
      reauth: () =>
        (pending ??= new Promise<boolean>(resolve => {
          setAsk(() => (ok: boolean) => {
            pending = null;
            setAsk(null);
            resolve(ok);
          });
        })),
    });
    return () => void setApiHooks({ reauth: async () => false });
  }, []);
  return ask && <ReauthDialog directory={directory} done={ask} />;
}
