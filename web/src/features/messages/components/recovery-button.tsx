// 刪除／復原訊息：右側常駐「⋯ 訊息操作」選單，點開才依權限顯示刪除／復原
import { useEffect, useRef, useState } from 'react';
import { api } from '../../../shared/api/api';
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
  const [asking, setAsking] = useState(false);
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  if (!msg.project || meType !== 'human') return null;
  const restore = !!msg.deletedAt;
  const capability = restore ? msg.canRestore : msg.canDelete;

  // 已刪除訊息取得權限後直接顯示「復原訊息」，兼顧既有復原操作體驗
  if (restore && capability) {
    return (
      <button
        type="button"
        className="btn small"
        data-message-recovery={msg.messageId}
        disabled={busy}
        onClick={() => void onRun(true)}
      >
        {L('復原訊息', 'Restore message')}
      </button>
    );
  }

  async function toggleMenu() {
    if (open) {
      setOpen(false);
      return;
    }
    if (capability == null) {
      setAsking(true);
      try {
        const one = await api<MsgItem>(`/api/messages/${encodeURIComponent(msg.messageId)}`);
        onMutated({ ...one, canDelete: !!one.canDelete, canRestore: !!one.canRestore });
        setOpen(true);
      } catch (err) {
        toast((err as Error).message);
      } finally {
        setAsking(false);
      }
      return;
    }
    setOpen(true);
  }

  return (
    <div className="msg-actions-wrap" ref={wrapRef}>
      <button
        ref={triggerRef}
        type="button"
        className="btn small msg-actions-btn"
        data-message-permission={msg.messageId}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={asking || busy}
        onClick={() => void toggleMenu()}
      >
        <span className="msg-act-ico" aria-hidden="true">
          ⋯
        </span>
        {L('訊息操作', 'Message actions')}
      </button>
      {open && (
        <div className="msg-actions-menu" role="group" aria-label={L('訊息操作', 'Message actions')}>
          {capability ? (
            <button
              type="button"
              className={restore ? 'msg-menu-item' : 'msg-menu-item danger'}
              data-message-recovery={msg.messageId}
              disabled={busy}
              onClick={() => {
                setOpen(false);
                void onRun(restore);
              }}
            >
              {restore ? L('復原訊息', 'Restore message') : L('刪除訊息', 'Delete message')}
            </button>
          ) : (
            <div className="msg-menu-empty" aria-disabled="true">
              {t('沒有可用的訊息操作')}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
