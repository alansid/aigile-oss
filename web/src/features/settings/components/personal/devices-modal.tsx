// 我的裝置與配對（舊版 openDevices、showPairCode）
import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../../../../shared/api/api';
import { logout } from '../../../../shared/auth/session';
import { L, t } from '../../../../shared/i18n';
import { confirmDialog } from '../../../../shared/ui/confirm';
import { Modal } from '../../../../shared/ui/modal';
import { toast } from '../../../../shared/ui/toast';
import { formatCountdownMmSs } from '../../logic';
import { useDevices } from '../../queries';
import { agoText, shortDate } from './time';

export function DevicesModal({
  meName,
  viewOnly,
  onClose,
}: {
  meName: string;
  viewOnly?: boolean;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const { data: items = [], isLoading, error } = useDevices();
  const [pair, setPair] = useState<{ code: string; expiresAt: string } | null>(null);
  const [leftMs, setLeftMs] = useState(0);

  useEffect(() => {
    if (!pair) return;
    const tick = () => setLeftMs(Math.max(0, Date.parse(pair.expiresAt) - Date.now()));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [pair]);

  async function requestPairCode() {
    try {
      const res = await api<{ code: string; expiresAt: string }>('/api/devices/pair-code', {
        method: 'POST',
      });
      setLeftMs(Date.parse(res.expiresAt) - Date.now());
      setPair(res);
    } catch (err) {
      toast((err as Error).message);
    }
  }

  async function logoutDevice(id: string, current?: boolean) {
    const ok = await confirmDialog({
      title: current
        ? L('登出這台裝置？', 'Log out this device?')
        : L('登出那台裝置？', 'Log out that device?'),
      confirmText: t('登出'),
      danger: !current,
      message: current
        ? L(
            '登出後這台要重新配對或用登入碼才能再登入。',
            'You will need to pair again or use a login code to sign back in here.',
          )
        : L(
            '那台裝置會立刻被登出，要重新配對才能再用。',
            'That device is signed out at once and must be paired again.',
          ),
    });
    if (!ok) return;
    try {
      await api(`/api/devices/${encodeURIComponent(id)}/logout`, { method: 'POST' });
      if (current) return void (await logout(false));
      await qc.invalidateQueries({ queryKey: ['my-devices'] });
      toast(L('已登出那台裝置', 'Device logged out'));
    } catch (err) {
      toast((err as Error).message);
    }
  }

  return (
    <Modal title={t('我的裝置')} size="narrow" onClose={onClose}>
      <div className="stack" data-testid="devices-modal">
        <p className="muted small">
          {L(
            `這些裝置正以「${meName}」登入。不認得的裝置請按「登出這台」。`,
            `Signed in as ${meName} on these devices. Log out any you do not recognise.`,
          )}
        </p>
        <ul className="dev-list">
          {isLoading && <li className="muted small">{t('載入中…')}</li>}
          {error && <li className="error">{error.message}</li>}
          {items.map(d => (
            <li key={d.id} className="dev-row">
              <div className="dev-main">
                <b>{d.label || L('瀏覽器', 'Browser')}</b>
                {d.current && <span className="pill-tag blue">{L('這台', 'Current')}</span>}
                <span className="muted small">
                  {L('最後使用', 'Last used')} {d.current ? L('現在', 'now') : agoText(d.lastUsedAt)} ·{' '}
                  {shortDate(d.createdAt)} {L('登入', 'signed in')}
                </span>
              </div>
              <button
                type="button"
                className="btn small"
                data-dev-out={d.id}
                onClick={() => void logoutDevice(d.id, d.current)}
              >
                {L('登出這台', 'Log out')}
              </button>
            </li>
          ))}
          {!isLoading && !error && !items.length && (
            <li className="muted small">{L('沒有其他裝置', 'No other devices')}</li>
          )}
        </ul>

        {!viewOnly && (
          <div className="dev-pair">
            {pair ? (
              <>
                <div
                  className={`pair-code${leftMs > 0 ? '' : ' expired'}`}
                  aria-label={L(
                    `配對碼 ${pair.code.split('').join(' ')}`,
                    `Pairing code ${pair.code.split('').join(' ')}`,
                  )}
                >
                  {pair.code.slice(0, 3)}
                  <span> </span>
                  {pair.code.slice(3)}
                </div>
                <p className="small">
                  {L(
                    `在新裝置打開 ${location.host}，登入頁選「配對裝置」，輸入這 6 位數字。`,
                    `Open ${location.host} on the new device, choose "Pair device" on the sign-in page and enter these 6 digits. `,
                  )}
                  <span className="pair-left">
                    {leftMs > 0
                      ? L(
                          `剩 ${formatCountdownMmSs(leftMs)}，只能用一次。`,
                          `${formatCountdownMmSs(leftMs)} left, single use.`,
                        )
                      : L('已過期，請重新產生。', 'Expired, generate a new one.')}
                  </span>
                </p>
                <button
                  type="button"
                  className="btn small"
                  data-dev-pair=""
                  onClick={() => void requestPairCode()}
                >
                  {L('重新產生', 'Regenerate')}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="btn primary"
                  data-dev-pair=""
                  onClick={() => void requestPairCode()}
                >
                  {L('＋配對新裝置', '+ Pair new device')}
                </button>
                <span className="muted small">
                  {L(
                    '在新裝置的登入頁選「配對裝置」，輸入這裡出現的 6 位數字。',
                    'On the new device choose "Pair device" on the sign-in page and enter the 6 digits shown here.',
                  )}
                </span>
              </>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
