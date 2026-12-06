// 怎麼停、更新啟動器、最近的啟動紀錄
import { L } from '../../../shared/i18n';
import { copyText } from '../../../shared/ui/copy';
import { Modal } from '../../../shared/ui/modal';
import { toast } from '../../../shared/ui/toast';
import { failRow } from '../fail-row';
import { LAUNCHER_CLI } from '../tools';
import type { LaunchJob, MyAiItem, RowContext } from '../types';
import { when } from '../when';

export function HowStopDialog({ ai, onClose }: { ai: MyAiItem; onClose: () => void }) {
  const own = !ai.launcher?.window;
  const pc = ai.launcher?.window?.launcherName ?? '';
  return (
    <Modal
      title={L(`怎麼停「${ai.name}」？`, `How to stop "${ai.name}"?`)}
      size="narrow"
      onClose={onClose}
      foot={
        <button className="btn" type="button" onClick={onClose}>
          {L('知道了', 'Got it')}
        </button>
      }
    >
      <p>
        {own
          ? L(
              '這個視窗是你自己貼一行開的，網頁關不了。',
              'You opened this window by pasting a line, so this page cannot close it.',
            )
          : L(
              '這個視窗沒有連上網頁，從這裡關不了。',
              'This window is not linked to this page, so it cannot be closed from here.',
            )}
      </p>
      <ol className="ma-how">
        <li>
          {own ? (
            L('到你開它的那台電腦', 'Go to the computer where you opened it')
          ) : (
            <>
              {L('到 ', 'Go to ')}
              <b>{pc}</b>
            </>
          )}
        </li>
        <li>{L(`找標題有「${ai.name}」的終端機視窗`, `Find the terminal window titled "${ai.name}"`)}</li>
        <li>
          {L('輸入 ', 'Type ')}
          <code>/exit</code>
          {L('，或直接關掉視窗', ', or just close the window')}
        </li>
      </ol>
      <p className="muted small">
        {own
          ? L(
              '關掉後最多 20 分鐘內，這裡會變「沒在跑」。',
              'It shows "Not running" within 20 minutes after you close it.',
            )
          : L(
              '關掉後 1 分鐘內，這裡會變「沒在跑」。',
              'It shows "Not running" within 1 minute after you close it.',
            )}
      </p>
    </Modal>
  );
}

export function HowUpdateDialog({ onClose }: { onClose: () => void }) {
  const cmd = `${LAUNCHER_CLI} start ${location.origin}`;
  const copy = async () =>
    toast((await copyText(cmd)) ? L('已複製', 'Copied') : L('複製失敗，請手動複製', 'Copy failed'));
  return (
    <Modal
      title={L('更新啟動器', 'Update the launcher')}
      size="narrow"
      onClose={onClose}
      foot={
        <>
          <button className="btn" type="button" onClick={onClose}>
            {L('關閉', 'Close')}
          </button>
          <button className="btn primary" type="button" onClick={copy}>
            {L('複製', 'Copy')}
          </button>
        </>
      }
    >
      <p>{L('到那台電腦打開終端機，貼這一行：', 'Open a terminal on that computer and paste:')}</p>
      <pre className="md-pre">{cmd}</pre>
      <p className="muted small">{L('跑完回到這裡按「啟動」。', 'Then come back and press Start.')}</p>
    </Modal>
  );
}

const jobWord = (status: string) =>
  ({
    pending: L('等電腦', 'waiting'),
    opened: L('開了', 'opened'),
    refused: L('沒開成', 'refused'),
    offline: L('電腦離線', 'computer offline'),
    timeout: L('逾時', 'timed out'),
  })[status] ?? status;

interface LogProps {
  ai: MyAiItem;
  logs: LaunchJob[];
  context: RowContext;
  onClose: () => void;
}
export function LaunchLogDialog({ ai, logs, context, onClose }: LogProps) {
  const mine = logs.filter(j => j.aiId === ai.participantId);
  return (
    <Modal
      title={L(`「${ai.name}」最近的啟動紀錄`, `Recent launches of "${ai.name}"`)}
      size="narrow"
      onClose={onClose}
    >
      {mine.length ? (
        <ul className="ma-logs">
          {mine.map(j => (
            <li key={j.id}>
              {j.createdAt && when(j.createdAt)} · {j.launcherName} · {jobWord(j.status)}
              {j.detail && ` · ${failRow(ai, j.detail, context).text}`}
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">{L('最近 20 筆紀錄裡沒有這隻 AI。', 'No record of this AI in the last 20.')}</p>
      )}
    </Modal>
  );
}
