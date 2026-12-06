// 取消登記一個資料夾（舊版 unregisterDialog）：電腦上的檔案不動
import { L, t } from '../../../shared/i18n';
import { Sheet, SheetTitle } from '../../../shared/ui/sheet';
import type { Computer } from '../types';
import { useUnregister } from '../use-unregister';

interface Props {
  device: Computer;
  folder: string;
  onClose: () => void;
}

export function UnregisterDialog(props: Props) {
  const u = useUnregister(props.device, props.folder, props.onClose);
  const { device, users, manualClose, needsUpgrade } = u;
  const running = users.filter(a => !needsUpgrade && a.running && a.canStop).map(a => a.name);
  const unbound = manualClose.filter(m => !users.some(a => a.aiId === m.aiId));
  const closed = needsUpgrade ? u.closedByHand : !manualClose.length;
  const ready = closed && (!users.length || u.untie);
  return (
    <Sheet className="ma-unregister" onClose={props.onClose}>
      <form
        onSubmit={e => {
          e.preventDefault();
          if (ready) void u.submit();
        }}
      >
        <div className="ma-launch-body">
          <SheetTitle>{t('取消登記這個資料夾？')}</SheetTitle>
          <b>{device.name}</b>
          <code>{props.folder}</code>
          <p className="ma-keep-files">{t('✓ 電腦上的資料夾和檔案都會保留，不會刪除。')}</p>
          {!!users.length && (
            <div className="ma-untie">
              <p>
                {L(
                  `⚠ 還有 ${users.length} 隻 AI 綁在這個資料夾：`,
                  `⚠ ${users.length} AIs are still bound to this folder:`,
                )}
              </p>
              {users.map(a => {
                const manual = manualClose.some(m => m.aiId === a.aiId);
                return (
                  <p key={a.aiId}>
                    <b>{a.name}</b>
                    <span className={`pill-tag ${a.running || manual ? 'green' : 'blue'}`}>
                      {t(a.running || manual ? '執行中' : '沒在跑')}
                    </span>
                    {manual && <small>{t('請先在電腦上關掉這個視窗')}</small>}
                  </p>
                );
              })}
              <label>
                <input type="checkbox" checked={u.untie} onChange={e => u.setUntie(e.target.checked)} />{' '}
                <span>{t(users.length === 1 ? '同時解除它的綁定' : '同時解除它們的綁定')}</span>
                {!!running.length && (
                  <span>{L(`（${running.join('、')} 會停止）`, ` (${running.join(', ')} will stop)`)}</span>
                )}
              </label>
            </div>
          )}
          {unbound.map(a => (
            <p key={a.aiId}>
              <b>{a.name}</b> · <span>{t('已解除綁定，視窗仍在執行。')}</span>
            </p>
          ))}
          {!!manualClose.length && !needsUpgrade && (
            <>
              <small>{t('在電腦上關掉上面的視窗後，按「重新檢查」。')}</small>
              <button type="button" className="btn small" onClick={() => void u.recheck()}>
                {t('重新檢查')}
              </button>
            </>
          )}
          {needsUpgrade && (
            <>
              <p>
                {t(
                  '舊版登記請先更新啟動器。若資料夾已搬走或不存在，請手動關閉這個資料夾的 AI 視窗和 watcher，再勾選下方確認。',
                )}
              </p>
              <label>
                <input
                  type="checkbox"
                  checked={u.closedByHand}
                  onChange={e => u.setClosedByHand(e.target.checked)}
                />{' '}
                <span>{t('資料夾已搬走或不存在，我已關閉它的所有 AI 視窗和 watcher')}</span>
              </label>
            </>
          )}
          <small>
            {t('取消後，AI 不能再選這個資料夾。要再用，到那個資料夾執行 npx aigile-cli 重新登記。')}
          </small>
          {!device.online && (
            <small className="ma-offline-note">
              {t('這台電腦離線中，電腦上的登記紀錄會在下次連上時一起清掉。')}
            </small>
          )}
          <p role="alert" className="error">
            {u.message}
          </p>
        </div>
        <footer>
          <div>
            <button type="button" className="btn" onClick={props.onClose}>
              {t('取消')}
            </button>
            <button className="btn danger" type="submit" disabled={!ready || u.busy}>
              {t('取消登記')}
            </button>
          </div>
        </footer>
      </form>
    </Sheet>
  );
}
