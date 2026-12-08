// 重發 Token 後「換上新 Token 並啟動」：走原本的啟動。啟動器開的視窗用裝置金鑰領接入設定時，
// 本機的舊 Token 對不上，伺服器當場換一組新的、只回這一次；網頁不傳 Token，平台也不存原文
import { useEffect, useState } from 'react';
import { api, type ApiError } from '../../shared/api/api';
import type { LauncherInfo } from './types';

const FAILED = ['refused', 'timeout', 'offline', 'cancelled'];
/** 電腦端最多等本人按允許 2 分鐘；超過這麼久還沒結果就當失敗，視窗才關得掉 */
const GIVE_UP_MS = 150_000;
const aiPath = (id: string, path: string) => `/api/my-ais/${encodeURIComponent(id)}/${path}`;

export type TokenWay = 'loading' | 'ready' | 'running' | 'old' | 'offline' | 'none';
export type Phase = 'idle' | 'sending' | 'done' | 'failed';

export function useTokenLaunch(aiId: string, enabled: boolean) {
  const [info, setInfo] = useState<LauncherInfo | null>(null);
  const [unread, setUnread] = useState(false);
  const [job, setJob] = useState<{ id: string; at: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState('');
  const [gaveUp, setGaveUp] = useState(false);

  const ai = info?.ais[aiId];
  const computer = info?.launchers.find(c => c.id === ai?.launcherId);
  const log = job ? info?.logs.find(j => j.id === job.id) : undefined;
  const pending = !!job && ai?.pendingJob?.id === job.id;
  // 「opened」只代表視窗開了；視窗裡領到接入設定（setupClaimed）才是 Token 換好了
  const claimed = !!log?.setupClaimed;
  const connected = claimed && !!log?.connected;
  const lost = !!log && !pending && (FAILED.includes(log.status) || (!!log.windowClosed && !log.connected));
  const done = !!log && !pending && !lost && log.status === 'opened' && claimed;
  const phase: Phase =
    refused || lost || gaveUp ? 'failed' : done ? 'done' : busy || job ? 'sending' : 'idle';

  const way: TokenWay = !info
    ? unread
      ? 'none'
      : 'loading'
    : !ai?.registered
      ? 'none'
      : !ai.launcherOnline
        ? 'offline'
        : !computer?.capabilities?.includes('local-consent-v1')
          ? 'old'
          : ai.running
            ? 'running'
            : 'ready';

  const settled = connected || phase === 'failed';
  const every = phase === 'idle' ? 3000 : 1500;
  const startedAt = job?.at;
  useEffect(() => {
    if (!enabled || settled) return;
    let gone = false;
    let timer = 0;
    const tick = async () => {
      try {
        const next = await api<LauncherInfo>('/api/launcher');
        if (gone) return;
        setInfo(next);
      } catch {
        if (gone) return;
        setUnread(true); // 讀不到就只留手動接上；下一輪再試
      }
      if (startedAt && Date.now() - startedAt > GIVE_UP_MS) setGaveUp(true);
      timer = window.setTimeout(() => void tick(), every);
    };
    void tick();
    return () => {
      gone = true;
      window.clearTimeout(timer);
    };
  }, [enabled, settled, every, startedAt]);

  async function start() {
    setBusy(true);
    setRefused('');
    setGaveUp(false);
    setJob(null);
    try {
      const r = await api<{ job: { id: string } }>(aiPath(aiId, 'launch'), { method: 'POST', body: {} });
      setJob({ id: r.job.id, at: Date.now() });
    } catch (e) {
      setRefused((e as ApiError).code || 'launch_failed');
    }
    setBusy(false);
  }

  /** 舊視窗還開著（用舊 Token，收尾訊息它回不了）：直接關 */
  async function stopOld() {
    const jobIds = ai?.window?.jobIds;
    if (jobIds) await api(aiPath(aiId, 'stop'), { method: 'POST', body: { jobIds, action: 'now' } });
  }

  const failure = !refused
    ? gaveUp || log?.status === 'timeout'
      ? '電腦沒回應'
      : log?.status === 'offline'
        ? 'launcher_offline'
        : log?.detail || 'launch_failed'
    : refused === 'LAUNCHER_OFFLINE'
      ? 'launcher_offline'
      : refused === 'LAUNCHER_UPDATE_REQUIRED'
        ? 'launcher_update_required'
        : refused;

  return {
    way,
    phase,
    start,
    stopOld,
    claimed,
    connected,
    /** 失敗代號 */
    failure,
    /** 電腦正在等本人按允許 */
    awaiting: pending && ai?.pendingJob?.detail === 'awaiting_local_confirmation',
    computer: computer?.name || ai?.launcherName || log?.launcherName || '',
    version: computer?.launcherVersion || computer?.upgradeFailure?.current || '',
    canStop: !!ai?.window?.canStop,
    folder: ai?.folder || '',
    tool: ai?.tool || '',
  };
}
