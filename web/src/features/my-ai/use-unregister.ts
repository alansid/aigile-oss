// 取消登記的狀態與送出：資料夾換過一代就重讀；停止中每 2 秒看一次
import { useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../../shared/api/api';
import { L, t } from '../../shared/i18n';
import { toast } from '../../shared/ui/toast';
import { folderName } from './computers';
import type { Computer } from './types';

interface Result {
  stopping?: boolean;
  removalId?: string;
  untied?: number;
}
const read = () => api<{ launchers: Computer[] }>('/api/launcher');

export function useUnregister(initial: Computer, folder: string, onClose: () => void) {
  const [device, setDevice] = useState(initial);
  const [untie, setUntie] = useState(false);
  const [closedByHand, setClosedByHand] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [generation] = useState(() => initial.folderUsage?.find(r => r.folder === folder)?.generation);
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  const needsUpgrade = !/^gen_/.test(generation || '');
  const users = (device.ais ?? []).filter(a => a.folder === folder);
  const manualClose: { aiId: string; name?: string }[] = users.filter(
    a => a.running && (needsUpgrade || !a.canStop),
  );
  for (const s of device.openSessions ?? [])
    if (
      s.folder === folder &&
      !users.some(a => a.aiId === s.aiId) &&
      !manualClose.some(a => a.aiId === s.aiId)
    )
      manualClose.push(s);

  /** 同一代資料夾還在就換成最新資料 */
  async function refresh() {
    const latest = await read();
    const fresh = latest.launchers.find(d => d.id === device.id);
    const same = fresh?.folderUsage?.some(f => f.folder === folder && f.generation === generation);
    if (same) setDevice(fresh!);
    return same;
  }
  async function recheck() {
    try {
      if (!(await refresh())) onClose();
    } catch (e) {
      setMessage((e as Error).message);
    }
  }
  async function submit() {
    setBusy(true);
    const route = '/api/launchers/' + encodeURIComponent(device.id);
    try {
      let result = await api<Result>(route + '/unregister-folder', {
        method: 'POST',
        body: {
          folder,
          generation,
          confirmedAiIds: users.map(a => a.aiId),
          manuallyClosed: closedByHand,
          sessionIds: needsUpgrade
            ? (device.openSessions ?? []).filter(s => s.folder === folder).map(s => s.sessionId)
            : users.flatMap(a => a.sessionIds ?? []),
        },
      });
      while (result.stopping && open.current) {
        setMessage(t('正在等候工作階段停止。'));
        await new Promise(resolve => setTimeout(resolve, 2000));
        if (!open.current) return;
        result = await api<Result>(`${route}/folder-removals/${encodeURIComponent(result.removalId!)}`);
      }
      if (!open.current) return;
      onClose();
      const name = folderName(folder);
      toast(
        result.untied
          ? L(
              `已取消登記 ${name}，並解除 ${result.untied} 隻 AI 的綁定。電腦上的檔案沒動。`,
              `Unregistered ${name} and unbound ${result.untied} AIs. Files on the computer are untouched.`,
            )
          : L(
              `已取消登記 ${name}。電腦上的檔案沒動。`,
              `Unregistered ${name}. Files on the computer are untouched.`,
            ),
      );
    } catch (e) {
      const err = e as ApiError;
      if (err.code === 'FOLDER_CHANGED') {
        const same = await refresh().catch(() => undefined);
        if (same === false) {
          onClose();
          return toast(err.message);
        }
      }
      setMessage(L(`沒取消成功：${err.message}。再試一次。`, `Not unregistered: ${err.message}. Try again.`));
      setBusy(false);
    }
  }
  return {
    device,
    users,
    manualClose,
    needsUpgrade,
    untie,
    setUntie,
    closedByHand,
    setClosedByHand,
    message,
    busy,
    recheck,
    submit,
  };
}
