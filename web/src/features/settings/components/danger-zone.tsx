// 基本資料最下面的「危險操作」（清空群聊、封存專案）與唯讀的鎖頭
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { api } from '../../../shared/api/api';
import { keys } from '../../../shared/api/keys';
import { L } from '../../../shared/i18n';
import { confirmDialog } from '../../../shared/ui/confirm';
import { toast } from '../../../shared/ui/toast';
import './basics-section.css';

export function LockIcon() {
  return (
    <svg
      className="ui-ico"
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </svg>
  );
}

export function DangerZone(props: {
  projectId: string;
  projectName: string;
  dirty: boolean;
  canClearChat?: boolean;
}) {
  const qc = useQueryClient();
  const navigate = useNavigate();

  async function clearChat() {
    const base = `/api/projects/${encodeURIComponent(props.projectId)}/messages`;
    try {
      const d = await api<{
        canClear?: boolean;
        name?: string;
        counts?: { messages?: number; files?: number };
        recoveryDays?: number;
        count?: number;
      }>(`${base}/clear-preview`);
      if (d.canClear === false) {
        toast(L('沒有清空群聊的權限', 'You cannot clear this conversation'));
        return;
      }
      const msgCount = d.counts?.messages ?? d.count ?? 0;
      const fileCount = d.counts?.files ?? 0;
      const days = d.recoveryDays ?? 0;
      const confirmName = d.name || props.projectName;
      const message =
        L(
          `將清空 ${msgCount} 則訊息與 ${fileCount} 個檔案。`,
          `Clear ${msgCount} messages and ${fileCount} files. `,
        ) +
        (days
          ? L(`可在 ${days} 天內復原。`, `They can be restored for ${days} days.`)
          : L(
              '復原期為零天，刪除後無法復原。',
              'Recovery is set to zero days. This deletion cannot be undone.',
            ));
      const ok = await confirmDialog({
        title: L('清空群聊？', 'Clear project chat?'),
        message,
        expectText: confirmName,
        confirmText: L('清空群聊', 'Clear project chat'),
        danger: true,
      });
      if (!ok) return;
      await api(`${base}/clear`, { method: 'POST', body: { confirmName } });
      await qc.invalidateQueries({ queryKey: keys.messages() });
      toast(L('已清空群聊', 'Project chat cleared'));
    } catch (err) {
      toast((err as Error).message);
    }
  }

  async function archive() {
    const ok = await confirmDialog({
      title: L('封存專案？', 'Archive project?'),
      message: L(
        `封存「${props.projectName}」後，不能再選它來發訊息或建卡；歷史內容保留，之後可以還原。`,
        `After archiving "${props.projectName}", no one can post or add cards in it. History is kept and you can restore it later.`,
      ),
      confirmText: L('封存這個專案', 'Archive this project'),
      danger: true,
    });
    if (!ok) return;
    if (
      props.dirty &&
      !(await confirmDialog({
        title: L('放棄變更？', 'Discard changes?'),
        message: L(
          '你改的設定還沒儲存，離開後會不見。',
          'You have unsaved changes. They will be lost if you leave.',
        ),
        confirmText: L('放棄變更', 'Discard changes'),
      }))
    )
      return;
    try {
      await api(`/api/projects/${encodeURIComponent(props.projectId)}/archive`, { method: 'POST' });
      await qc.invalidateQueries({ queryKey: keys.projects() });
      void navigate('/');
    } catch (err) {
      toast((err as Error).message);
    }
  }

  return (
    <section className="settings-danger" data-testid="settings-section-danger">
      <div className="settings-danger-head">
        <h3>{L('危險操作', 'Danger zone')}</h3>
        <p>
          {L(
            '這兩件事會影響整個專案，所以放在最後，按下去前都會再問一次。',
            'These two affect the whole project, so they are last and always ask once more.',
          )}
        </p>
      </div>
      {props.canClearChat && (
        <div className="settings-action-row">
          <div className="settings-action-copy">
            <b>{L('清空這個專案的群聊訊息', "Clear this project's chat messages")}</b>
            <small className="muted">
              {L('復原期內可以還原', 'Can be restored during the retention period')}
            </small>
          </div>
          <button
            type="button"
            className="btn danger-outline"
            data-clear-project-chat=""
            onClick={() => void clearChat()}
          >
            {L('清空群聊…', 'Clear project chat…')}
          </button>
        </div>
      )}
      <div className="settings-action-row">
        <div className="settings-action-copy">
          <b>{L('封存後不能再發訊息或建卡', 'No more posts or new cards after archiving')}</b>
          <small className="muted">
            {L('歷史保留，之後可以還原', 'History is kept; you can restore it later')}
          </small>
        </div>
        <button
          className="btn danger-outline settings-archive"
          type="button"
          data-settings-archive=""
          onClick={() => void archive()}
        >
          {L('封存這個專案…', 'Archive this project…')}
        </button>
      </div>
    </section>
  );
}
