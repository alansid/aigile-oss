// 技能同步的狀態：讀清單、含腳本先允許、送出、每 4 秒看進度（最多 15 分鐘）
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api/api';
import { ENDED, inProject, merge, type SyncAi, type SyncSkill } from './skill-sync-model';
import { toast } from './toast';

export interface Pair {
  ai: SyncAi;
  skill: SyncSkill;
  checked: boolean;
}
export interface AllowStep {
  ids: string[];
  project: string | null;
  pairs: Pair[];
}
type Items = { items: SyncAi[] };

export function useSkillSync(run?: string[], scope: string | null = null) {
  const [items, setItems] = useState<SyncAi[] | null>(null);
  const [error, setError] = useState('');
  const [runIds, setRunIds] = useState<string[]>([]);
  const [allow, setAllow] = useState<AllowStep | null>(null);
  const [sending, setSending] = useState(false);
  const until = useRef(0);
  const started = useRef(false);

  const send = useCallback(
    async (ids: string[], allowed: { aiId: string; skillId: string }[], project: string | null) => {
      setSending(true);
      try {
        const body = { aiIds: ids, allow: allowed, ...(project ? { project } : {}) };
        const r = await api<Items>('/api/skill-sync', { method: 'POST', body });
        until.current = Date.now() + 15 * 60_000;
        setRunIds(before => [...new Set([...before, ...ids])]);
        setItems(before => merge(before ?? [], r.items));
        setAllow(null);
      } catch (e) {
        toast((e as Error).message);
      } finally {
        setSending(false);
      }
    },
    [],
  );
  /** project：只同步這個專案時，只列那個專案含腳本的技能 */
  const start = useCallback(
    async (list: SyncAi[], ids: string[], project: string | null) => {
      const pairs = list
        .filter(a => ids.includes(a.aiId))
        .map(a => (project ? inProject(a, project) : a))
        .flatMap(ai =>
          ai.skills.filter(s => s.hasScripts && !s.allowed).map(skill => ({ ai, skill, checked: true })),
        );
      if (pairs.length) return setAllow({ ids, project, pairs });
      await send(ids, [], project);
    },
    [send],
  );

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    api<Items>('/api/skill-sync').then(
      async r => {
        setItems(r.items);
        const ids = r.items.filter(a => run?.includes(a.aiId)).map(a => a.aiId);
        if (ids.length) await start(r.items, ids, scope);
      },
      (e: Error) => setError(e.message),
    );
  }, [run, start, scope]);

  const waiting = (items ?? []).some(a => runIds.includes(a.aiId) && !ENDED.includes(a.sync.state));
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => {
      if (Date.now() > until.current) return clearInterval(timer);
      api<Items>('/api/skill-sync?ids=' + encodeURIComponent(runIds.join(','))).then(
        r => setItems(before => merge(before ?? [], r.items)),
        () => {},
      );
    }, 4000);
    return () => clearInterval(timer);
  }, [waiting, runIds]);

  return { items, error, runIds, allow, setAllow, sending, send, start };
}
