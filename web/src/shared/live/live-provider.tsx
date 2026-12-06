// 即時更新 Provider、Hook 與頂端斷線橫幅（照舊版 #conn-banner）
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { setApiHooks } from '../api/api';
import { getToken } from '../auth/session';
import { t } from '../i18n';
import { LiveEngine } from './live-engine';
import type { LiveListeners, LiveStatus } from './types';

const LiveContext = createContext<LiveEngine | null>(null);

const IDLE_STATUS: LiveStatus = { sseConnected: false, connDown: false, lastEventAt: null };
const noopSubscribe = () => () => {};

export function LiveProvider({
  page,
  openCardId = null,
  children,
}: {
  page: string;
  openCardId?: string | null;
  children: ReactNode;
}) {
  const queryClient = useQueryClient();
  const [engine] = useState(() => new LiveEngine(queryClient, { getToken }));

  useEffect(() => {
    engine.setPageContext({ page, openCardId });
  }, [engine, page, openCardId]);

  useEffect(() => {
    setApiHooks({ wrote: engine.pullSoon });
    engine.start();
    return () => {
      engine.stop();
      setApiHooks({ wrote: () => {} });
    };
  }, [engine]);

  return <LiveContext.Provider value={engine}>{children}</LiveContext.Provider>;
}

export function useLive(): LiveEngine | null {
  return useContext(LiveContext);
}

export function useLiveStatus(): LiveStatus {
  const engine = useLive();
  return useSyncExternalStore(
    engine ? engine.subscribeStatus : noopSubscribe,
    engine ? engine.getStatus : () => IDLE_STATUS,
  );
}

export function useLiveEvents(listener: LiveListeners) {
  const engine = useLive();
  const ref = useRef(listener);
  useEffect(() => {
    ref.current = listener;
  }, [listener]);

  useEffect(() => {
    if (!engine) return;
    return engine.subscribeEvents({
      onMessageDelete: ev => ref.current.onMessageDelete?.(ev),
      onJoinDecided: p => ref.current.onJoinDecided?.(p),
      onProjectRequestsUpdated: () => ref.current.onProjectRequestsUpdated?.(),
      onNewMessages: items => ref.current.onNewMessages?.(items),
    });
  }, [engine]);
}

export function ConnBanner() {
  const { connDown } = useLiveStatus();
  return (
    <div id="conn-banner" className="conn-banner" role="status" hidden={!connDown} data-testid="conn-banner">
      {t('連線中斷，重試中…')}
    </div>
  );
}
