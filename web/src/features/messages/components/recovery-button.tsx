// 刪除／復原訊息（舊版 messageRecoveryButton）：清單沒帶能不能做時，先給「訊息操作」問單則
import { useState } from 'react';
import { api } from '../../../shared/api/api';
import { useProjects } from '../../../shared/api/queries';
import { L, t } from '../../../shared/i18n';
import { toast } from '../../../shared/ui/toast';
import type { MsgItem } from '../types';

export function RecoveryButton({
  msg,
  meType,
  busy,
  onRun,
  onMutated,
}: {
  msg: MsgItem;
  meType?: string;
  busy: boolean;
  onRun: (restore: boolean) => Promise<void>;
  onMutated: (updated: MsgItem) => void;
}) {
  const projects = useProjects().data?.items;
  const [asking, setAsking] = useState(false);
  if (!msg.project || meType !== 'human') return null;
  const restore = !!msg.deletedAt;
  const capability = restore ? msg.canRestore : msg.canDelete;
  if (capability == null && projects?.some(p => p.id === msg.project && p.visibility)) {
    return (
      <button
        type="button"
        className="link small"
        data-message-permission={msg.messageId}
        disabled={asking}
        onClick={async () => {
          setAsking(true);
          try {
            const one = await api<MsgItem>(`/api/messages/${encodeURIComponent(msg.messageId)}`);
            if (!(one.deletedAt ? one.canRestore : one.canDelete)) toast(t('沒有可用的訊息操作'));
            onMutated({ ...one, canDelete: !!one.canDelete, canRestore: !!one.canRestore });
          } catch (err) {
            toast((err as Error).message);
          } finally {
            setAsking(false);
          }
        }}
      >
        {L('訊息操作', 'Message actions')}
      </button>
    );
  }
  if (!capability) return null;
  return (
    <button
      type="button"
      className={restore ? 'btn small' : 'btn small danger-outline'}
      data-message-recovery={msg.messageId}
      disabled={busy}
      onClick={() => void onRun(restore)}
    >
      {restore ? L('復原訊息', 'Restore message') : L('刪除訊息', 'Delete message')}
    </button>
  );
}
