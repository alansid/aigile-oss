import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, ApiError } from '../../../shared/api/api';
import type { DeviceToken } from '../../../shared/api/types';
import { rememberDevice } from '../../../shared/auth/session';
import { sessionStore } from '../../../shared/auth/store';
import { t } from '../../../shared/i18n';
import { Trans } from '../../../shared/i18n/trans';
import { groupName } from '../../../shared/ui/group-name';
import { BrandWall } from '../components/brand-wall';

const RESCUE_KEY = 'aigile-switch-rescue';

function takeToken() {
  const fromUrl = decodeURIComponent(location.pathname.replace(/^\/rescue\/?/, ''));
  if (!fromUrl) return sessionStore.get(RESCUE_KEY) || '';
  sessionStore.set(RESCUE_KEY, fromUrl);
  history.replaceState(null, '', '/rescue');
  return fromUrl;
}

/** 主機救援連結：按「登入」才用掉（避免連結預覽先把它用掉） */
export function RescuePage() {
  const navigate = useNavigate();
  const [token] = useState(takeToken);
  const [error, setError] = useState(() =>
    token ? '' : t('這個救援連結已失效（15 分鐘、只能用一次）。請聯絡管理員。'),
  );
  const [usable, setUsable] = useState(!!token);
  const [busy, setBusy] = useState(false);

  async function go() {
    setError('');
    setBusy(true);
    try {
      const result = await api<DeviceToken>('/api/auth/rescue', { method: 'POST', body: { token } });
      sessionStore.del(RESCUE_KEY);
      rememberDevice(result.token);
      navigate('/', { replace: true });
    } catch (e) {
      const err = e as ApiError;
      setBusy(false);
      setError(err.message);
      if (err.code === 'RESCUE_INVALID') {
        sessionStore.del(RESCUE_KEY);
        setUsable(false);
      }
    }
  }
  return (
    <section id="invite" className="join" data-testid="rescue">
      <BrandWall />
      <div className="join-card" id="invite-card" aria-live="polite">
        <h1 data-group-name>{groupName}</h1>
        <p className="inv-from">{t('主機救援登入')}</p>
        <p>
          <Trans
            k="用這個一次性連結，以<0>管理員</0>身分登入這台裝置。連結 15 分鐘內有效、只能用一次；登入後管理員會收到安全通知。"
            tags={[c => <b>{c}</b>]}
          />
        </p>
        <p id="rsc-error" className="error" role="alert">
          {error}
        </p>
        {usable && (
          <button className="btn primary" type="button" id="rsc-go" disabled={busy} onClick={go}>
            {t('登入')}
          </button>
        )}
        <p>
          <a
            href="/"
            className="link"
            id="rsc-home"
            onClick={e => {
              e.preventDefault();
              sessionStore.del(RESCUE_KEY);
              navigate('/', { replace: true });
            }}
          >
            {t('回登入頁')}
          </a>
        </p>
      </div>
    </section>
  );
}
