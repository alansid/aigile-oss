// 一次移除舊的電腦：先列清單、自己勾；按下去前再讀一次，這中間上線的不移除
import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../../../shared/api/api';
import { L } from '../../../shared/i18n';
import { Sheet, SheetTitle } from '../../../shared/ui/sheet';
import { toast } from '../../../shared/ui/toast';
import { folderName, oldComputers, seenText } from '../computers';
import type { Computer } from '../types';

const read = () => api<{ launchers: Computer[] }>('/api/launcher');
const names = (list: string[]) => list.join(L('、', ', '));
const where = (c: Computer) =>
  [
    c.folders?.length
      ? L('資料夾 ', c.folders.length > 1 ? 'Folders ' : 'Folder ') + names(c.folders.map(folderName))
      : L('沒有登記資料夾', 'No folders'),
    c.ais?.length
      ? L('還有 AI 綁在這台：', 'AIs still bound here: ') + names(c.ais.map(a => a.name ?? ''))
      : L('沒有 AI 在用', 'No AI uses this'),
  ].join(' · ');

export function RemoveOldDialog({ onClose }: { onClose: () => void }) {
  const [list, setList] = useState<Computer[] | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    read().then(
      latest => {
        const ids = oldComputers(latest.launchers);
        const found = latest.launchers.filter(c => ids.has(c.id));
        if (!found.length) return onClose();
        setList(found);
        setPicked(found.filter(c => !c.ais?.length).map(c => c.id));
      },
      (e: Error) => {
        toast(e.message);
        onClose();
      },
    );
    // 只在打開時讀一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    let done = 0;
    try {
      const still = oldComputers((await read()).launchers);
      const go = picked.filter(id => still.has(id));
      for (const id of go) {
        await api(`/api/launchers/${encodeURIComponent(id)}/disable`, { method: 'POST' });
        done++;
      }
      const skipped = picked.length - go.length;
      toast(
        L(`已移除 ${done} 台`, `Removed ${done}`) +
          (skipped
            ? L(
                `；${skipped} 台剛上線或已移除，沒有動`,
                `; ${skipped} came online or were already removed, left as is`,
              )
            : ''),
      );
      onClose();
    } catch (e) {
      setError(
        L(`移除了 ${done} 台，後面的沒成功：`, `Removed ${done}; the rest failed: `) + (e as Error).message,
      );
      setBusy(false);
    }
  }

  if (!list) return null;
  return (
    <Sheet className="ma-remove-old" onClose={onClose}>
      <form onSubmit={e => void submit(e)}>
        <div className="ma-launch-body">
          <SheetTitle>{L('移除舊的電腦', 'Remove older entries')}</SheetTitle>
          <p>
            {L(
              '勾選要移除的。移除後，綁在上面的 AI 要重新選電腦；在線的電腦和正在跑的視窗不受影響，電腦上的檔案不會動。',
              'Pick the ones to remove. AIs bound to them will need a computer again. Online computers and running windows are unaffected, and files stay untouched.',
            )}
          </p>
          <div className="ma-old-list">
            {list.map(c => (
              <label className="ma-old-row" key={c.id}>
                <input
                  type="checkbox"
                  checked={picked.includes(c.id)}
                  onChange={e =>
                    setPicked(e.target.checked ? [...picked, c.id] : picked.filter(x => x !== c.id))
                  }
                />
                <span>
                  <b>{c.name}</b> <small>{seenText(c)}</small>
                  <small>{where(c)}</small>
                </span>
              </label>
            ))}
          </div>
          <p role="alert">{error}</p>
        </div>
        <footer>
          <div>
            <button className="btn" type="button" onClick={onClose}>
              {L('取消', 'Cancel')}
            </button>
            <button className="btn danger-outline" type="submit" disabled={busy || !picked.length}>
              {L(`移除 ${picked.length} 台`, `Remove ${picked.length}`)}
            </button>
          </div>
        </footer>
      </form>
    </Sheet>
  );
}
