import { useState, type FormEvent } from 'react';
import { api, ApiError } from '../../../shared/api/api';
import { t } from '../../../shared/i18n';
import { Trans } from '../../../shared/i18n/trans';
import { PasswordInput } from '../components/password-input';
import { useCredFields } from '../components/use-cred-fields';

/** 預設管理員第一次登入：帳號和密碼都改了才進主畫面 */
export function MustChangePage() {
  const cred = useCredFields('mc');
  const [current, setCurrent] = useState('');
  const [currentError, setCurrentError] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState('');

  function failed(err: ApiError) {
    setBusy(false);
    const field = { newPassword: 'password', newPasswordAgain: 'passwordAgain' }[err.field] || err.field;
    if (field === 'currentPassword' || /目前密碼/.test(err.raw ?? '')) setCurrentError(err.message);
    else if (!cred.serverError(field, err.message)) setError(err.message);
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!current) return setCurrentError(t('請先填目前密碼'));
    if (!cred.check()) return;
    const { username, password, passwordAgain } = cred.values;
    setBusy(true);
    const body = {
      username,
      currentPassword: current,
      newPassword: password,
      newPasswordAgain: passwordAgain,
    };
    await api('/api/me/password', { method: 'PUT', body })
      .then(() => setDone(username.toLowerCase()))
      .catch(failed);
  }

  if (done)
    return (
      <section id="must-change" className="must-change" data-testid="must-change">
        <div className="mc-form join-pane">
          <h1>{t('帳號密碼已改好')}</h1>
          <p>
            <Trans
              k="下次登入請用帳號 <0>{name}</0> 和剛設的新密碼。"
              vars={{ name: done }}
              tags={[c => <b className="mc-user">{c}</b>]}
            />
          </p>
          <p className="muted small">{t('其他裝置已登出，要用新的帳號密碼重新登入。')}</p>
          <button
            className="btn primary"
            type="button"
            id="mc-go"
            autoFocus
            onClick={() => location.reload()}
          >
            {t('開始使用')}
          </button>
        </div>
      </section>
    );
  return (
    <section id="must-change" className="must-change" data-testid="must-change">
      <div className="mc-banner" role="alert">
        {t('⚠ 還在用預設帳密：請先改帳號和密碼，改好才能用其他功能。')}
      </div>
      <form className="mc-form join-pane" id="mc-form" noValidate onSubmit={submit}>
        <h1>{t('改掉預設帳號密碼')}</h1>
        <p className="muted small">
          {t('這是系統自動建的管理員帳號。改好後，其他裝置要用新的帳號密碼登入。')}
        </p>
        <label>
          {t('目前密碼')}
          <PasswordInput
            name="current"
            id="mc-cur"
            autoFocus
            autoComplete="current-password"
            required
            aria-describedby="mc-cur-hint"
            aria-invalid={currentError ? true : undefined}
            value={current}
            data-testid="must-change-current"
            onChange={e => {
              setCurrent(e.target.value);
              setCurrentError('');
            }}
          />
        </label>
        <p className={`field-hint cred-hint${currentError ? ' cred-err' : ''}`} id="mc-cur-hint">
          {currentError || t('剛才登入用的密碼')}
        </p>
        {cred.fields}
        <p className="error" id="mc-err" role="alert">
          {error}
        </p>
        <button className="btn primary" type="submit" disabled={busy} data-testid="must-change-submit">
          {t('儲存')}
        </button>
      </form>
    </section>
  );
}
