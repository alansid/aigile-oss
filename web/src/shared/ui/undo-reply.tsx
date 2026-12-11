import { useEffect, useRef, useState } from 'react';
import { L } from '../i18n';

export function useUndoableReply() {
  const [pending, setPending] = useState(false);
  const cancelRef = useRef<(() => void) | null>(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      cancelRef.current?.();
    };
  }, []);

  const wait = () =>
    new Promise<boolean>(resolve => {
      if (!mounted.current) return resolve(false);
      setPending(true);
      const timer = window.setTimeout(() => finish(true), 5000);
      function finish(send: boolean) {
        window.clearTimeout(timer);
        cancelRef.current = null;
        if (mounted.current) setPending(false);
        resolve(send);
      }
      cancelRef.current = () => finish(false);
    });
  return { pending, wait, cancel: () => cancelRef.current?.() };
}

export function ReplyUndo({ cancel, answer }: { cancel: () => void; answer?: string }) {
  return (
    <div className="row wrap attention-undo">
      <span role="status">
        {answer && <b>{answer} · </b>}
        {L('回覆將在 5 秒後送出', 'Reply will be sent in 5 seconds')}
      </span>
      <button type="button" className="link small" onClick={cancel}>
        {L('復原', 'Undo')}
      </button>
    </div>
  );
}
