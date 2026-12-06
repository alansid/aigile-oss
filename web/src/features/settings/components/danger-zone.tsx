// 基本資料最下面的「危險操作」與唯讀的鎖頭（舊版 renderProjectSettings）
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { api } from '../../../shared/api/api';
import { keys } from '../../../shared/api/keys';
import { L } from '../../../shared/i18n';
import { confirmDialog } from '../../../shared/ui/confirm';
import { toast } from '../../../shared/ui/toast';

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

export function DangerZone(props: { projectId: string; projectName: string; dirty: boolean }) {
  const qc = useQueryClient();
  const navigate = useNavigate();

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
    <section className="settings-danger">
      <h3>{L('危險操作', 'Danger zone')}</h3>
      <p>
        {L(
          '封存後不能再選這個專案發訊息或建卡；歷史內容保留，之後可以還原。',
          'After archiving, no one can post or add cards here. History is kept and you can restore it later.',
        )}
      </p>
      <button
        className="btn danger-outline settings-archive"
        type="button"
        data-settings-archive=""
        onClick={() => void archive()}
      >
        {L('封存這個專案…', 'Archive this project…')}
      </button>
    </section>
  );
}
