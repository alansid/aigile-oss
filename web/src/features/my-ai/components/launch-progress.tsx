// 送出啟動後：等電腦確認 → 啟動並接入；失敗寫原因＋下一步，附複製診斷
import { useEffect, useState } from 'react';
import { api } from '../../../shared/api/api';
import { L, t } from '../../../shared/i18n';
import { Sheet, SheetTitle } from '../../../shared/ui/sheet';
import { toast } from '../../../shared/ui/toast';
import { copyDiagnostic } from '../diagnostic';
import { failRow } from '../fail-row';
import { toolName } from '../tools';
import { useNow } from '../use-now';
import type { LauncherInfo, MyAiItem, RowContext } from '../types';

const CONFIRM_MS = 120000;
const FAILED = ['refused', 'timeout', 'offline', 'cancelled'];

interface Props {
  ai: MyAiItem;
  jobId: string;
  device: string;
  folder: string;
  tool: string;
  context: RowContext;
  /** 啟動成功後按「完成」 */
  onDone: () => void;
  /** 回到選電腦資料夾重新送出 */
  onRetry: () => void;
  onClose: () => void;
}

export function LaunchProgress({
  ai,
  jobId,
  device,
  folder,
  tool,
  context,
  onDone,
  onRetry,
  onClose,
}: Props) {
  const [info, setInfo] = useState<LauncherInfo | null>(null);
  const [error, setError] = useState('');
  const [cancelling, setCancelling] = useState(false);
  /** 取消被伺服器擋下（電腦端已按允許）：之後可以安全關閉，工作照常進行 */
  const [late, setLate] = useState(false);
  const now = useNow(1000);

  const current = info?.ais[ai.participantId]?.pendingJob;
  const log = info?.logs.find(j => j.id === jobId);
  const pending = current?.id === jobId;
  const done = !pending && !!log && log.status === 'opened' && !!log.connected;
  const failed = !pending && !!log && !done && (!!log.windowClosed || FAILED.includes(log.status));
  const stop = done || failed;

  useEffect(() => {
    if (stop) return;
    let gone = false;
    let timer = 0;
    const tick = async () => {
      try {
        const next = await api<LauncherInfo>('/api/launcher');
        if (gone) return;
        setInfo(next);
        setError('');
      } catch (e) {
        if (!gone) setError((e as Error).message);
      }
      if (!gone) {
        timer = window.setTimeout(() => void tick(), 1500);
      }
    };
    void tick();
    return () => {
      gone = true;
      window.clearTimeout(timer);
    };
  }, [stop]);

  const computer = info?.launchers.find(c => c.id === device);
  const name = computer?.name || log?.launcherName || ai.launcher?.launcherName || '';
  const awaiting = pending && current.detail === 'awaiting_local_confirmation';
  const remaining = awaiting
    ? Math.min(
        CONFIRM_MS / 1000,
        Math.max(0, Math.ceil((Date.parse(current.updatedAt ?? '') + CONFIRM_MS - now) / 1000)),
      )
    : null;
  const problem =
    failed && log
      ? failRow(
          {
            ...ai,
            launcher: { ...ai.launcher, launcherName: name || ai.launcher?.launcherName, folder, tool },
          },
          log.status === 'timeout'
            ? 'confirmation_timeout'
            : log.status === 'offline'
              ? 'launcher_offline'
              : log.detail || 'launch_failed',
          context,
        )
      : null;

  const title = done
    ? L('已啟動 · ', 'Started · ')
    : failed
      ? L('啟動失敗 · ', 'Could not start · ')
      : L('等待電腦確認 · ', 'Waiting for the computer · ');

  async function cancel() {
    setCancelling(true);
    try {
      await api(`/api/my-ais/${encodeURIComponent(ai.participantId)}/launch/${encodeURIComponent(jobId)}`, {
        method: 'DELETE',
      });
      onClose();
    } catch (e) {
      setError((e as Error).message);
      setCancelling(false);
      setLate(true);
    }
  }

  return (
    <Sheet onClose={done || failed ? onDone : late ? onClose : () => void cancel()}>
      <div className="ma-launch-body" data-testid="launch-progress">
        <SheetTitle>
          {title}
          {ai.name}
        </SheetTitle>
        <ol className="ma-steps ma-launch-steps">
          <li data-step="done">
            <span aria-hidden="true">✓</span>
            {L('請求已送出', 'Request sent')}
          </li>
          <li role="status" data-launch-progress data-step={failed ? 'failed' : done ? 'done' : 'active'}>
            <span aria-hidden="true">{failed ? '✕' : done ? '✓' : '●'}</span>
            {done
              ? L('已啟動並接入。', 'Started and connected.')
              : failed
                ? L('啟動失敗', 'Could not start')
                : awaiting
                  ? L('請在電腦上按允許或拒絕。', 'Allow or deny on the computer.')
                  : pending
                    ? L('正在等待電腦。', 'Waiting for the computer.')
                    : L('視窗已開啟，等待接入。', 'Window opened; waiting for connection.')}
          </li>
          <li data-step={done ? 'done' : 'pending'}>
            <span aria-hidden="true">{done ? '✓' : '○'}</span>
            {L('啟動工具並接入', 'Start tool and connect')}
          </li>
        </ol>
        <p data-launch-message data-failed={failed || undefined} role={failed ? 'alert' : undefined}>
          {problem
            ? [problem.text, problem.sub].filter(Boolean).join(' · ')
            : done
              ? [name, folder, toolName(tool)].filter(Boolean).join(' · ')
              : name + (remaining === null ? '' : L(` · 剩 ${remaining} 秒`, ` · ${remaining}s remaining`))}
        </p>
        {awaiting && (
          <details>
            <summary>{L('找不到確認視窗？', 'Cannot find the confirmation window?')}</summary>
            <p>
              {t(
                '確認視窗在那台電腦的桌面上，可能被其他視窗蓋住，請看工作列。網頁不能代按；超過 2 分鐘沒按會視同拒絕。',
              )}
            </p>
          </details>
        )}
        <p role="alert">{error}</p>
      </div>
      <footer>
        <div>
          {failed && (
            <button
              className="btn"
              type="button"
              onClick={() =>
                void copyDiagnostic({
                  status: log?.status,
                  error: log?.detail || 'launch_failed',
                  at: log?.finishedAt || log?.createdAt,
                }).then(m => toast(m))
              }
            >
              {L('複製診斷', 'Copy diagnostics')}
            </button>
          )}
          {failed ? (
            <>
              <button className="btn" type="button" onClick={onDone}>
                {L('關閉', 'Close')}
              </button>
              <button className="btn primary" type="button" onClick={onRetry}>
                {L('重試', 'Retry')}
              </button>
            </>
          ) : done ? (
            <button className="btn primary" type="button" onClick={onDone}>
              {L('完成', 'Done')}
            </button>
          ) : (
            <button
              className="btn"
              type="button"
              onClick={() => (late ? onClose() : void cancel())}
              disabled={cancelling}
            >
              {late ? L('關閉', 'Close') : L('取消等待', 'Stop waiting')}
            </button>
          )}
        </div>
      </footer>
    </Sheet>
  );
}
