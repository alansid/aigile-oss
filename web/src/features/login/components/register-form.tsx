import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, ApiError } from '../../../shared/api/api';
import type { DeviceToken, Health } from '../../../shared/api/types';
import { authLogin } from '../../../shared/auth/session';
import { t } from '../../../shared/i18n';
import { useCredFields } from './use-cred-fields';
import { useTurnstile } from '../../../shared/auth/use-turnstile';

interface Props {
  health: Health;
  mode: 'setup' | 'register';
  onBack: () => void;
}

/** 建立群組（第一位）或開放註冊 */
export function RegisterForm({ health, mode, onBack }: Props) {
  const cred = useCredFields('jn');
  const { shown, failed, box, token, mount, reset } = useTurnstile(health.turnstileSiteKey);
  const [error, setError] = useState('');
  const [roomBad, setRoomBad] = useState(false);
  const room = useRef<HTMLInputElement>(null);
  useEffect(() => void mount(), [mode, mount]);

  async function send(data: FormData) {
    const turnstileToken = token.current;
    const body = { ...Object.fromEntries(data), ...(turnstileToken && { turnstileToken }) };
    const result = await api<DeviceToken>('/api/join', { method: 'POST', body }).finally(() => {
      if (turnstileToken) reset();
    });
    await authLogin('code', { code: result.token });
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError('');
    if (!cred.check()) return;
    const data = new FormData(e.currentTarget);
    const missingRoom = !!health.roomCodeRequired && !String(data.get('roomCode') ?? '').trim();
    setRoomBad(missingRoom);
    if (missingRoom) {
      setError(t('請輸入群組密碼')); // 沒填就先擋，不送出去被當成猜錯
      room.current?.focus();
      return;
    }
    try {
      await send(data);
    } catch (e2) {
      const err = e2 as ApiError;
      if (!cred.serverError(err.field, err.message)) setError(err.message);
      if (err.captchaRequired) mount();
    }
  }

  return (
    <form id="join-form" className="join-pane" noValidate onSubmit={submit} data-testid="join-form">
      <p className="muted small" id="join-desc">
        {mode === 'register'
          ? t(
              '填名稱、角色，再設一組帳號密碼（之後用它登入）。註冊後在主畫面申請加入專案，群組管理員或專案 leader 核准後，就看得到專案的訊息與卡片。',
            )
          : t('建立群組：輸入你的名稱與角色，你會是群組管理員，之後用邀請連結加人。')}
      </p>
      <label>
        {t('名稱')}
        <input
          name="name"
          autoFocus={mode === 'register'}
          required
          maxLength={40}
          autoComplete="nickname"
          placeholder={t('例如：王小明')}
        />
      </label>
      <label>
        {t('角色')}
        <input name="role" maxLength={20} list="role-list" placeholder="PO / BA / UX / PG / QA / Sponsor" />
      </label>
      <datalist id="role-list">
        {['PO', 'BA', 'UX', 'PG', 'QA', 'Sponsor'].map(r => (
          <option key={r} value={r} />
        ))}
      </datalist>
      <div id="join-cred" className="join-cred">
        {cred.fields}
      </div>
      {health.roomCodeRequired && (
        <label id="room-code-field">
          {t('房間碼')}
          <input
            name="roomCode"
            ref={room}
            type="password"
            autoComplete="current-password"
            aria-invalid={roomBad || undefined}
            placeholder={t('請向群組管理員索取')}
          />
        </label>
      )}
      <div id="join-ts" className="ts-box" hidden={!shown}>
        <div className="ts-widget" ref={box}>
          {failed}
        </div>
      </div>
      <p id="join-error" className="error" role="alert">
        {error}
      </p>
      <button className="btn primary" type="submit" id="join-submit">
        {mode === 'register' ? t('註冊') : t('建立群組')}
      </button>
      {mode === 'register' && (
        <button type="button" className="link small join-back" id="join-back" onClick={onBack}>
          {t('已經有帳號？回登入')}
        </button>
      )}
    </form>
  );
}
