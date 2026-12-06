// 進專案時記「最近去過」（總覽的專案排序用）；10 分鐘內不重記
import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../../shared/api/api';
import { keys } from '../../shared/api/keys';
import type { ProjectList } from '../../shared/api/types';

export function useRecordVisit(projectId: string) {
  const client = useQueryClient();
  const loaded = !!client.getQueryData(keys.projects());
  useEffect(() => {
    if (!projectId) return;
    const project = client.getQueryData<ProjectList>(keys.projects())?.items.find(p => p.id === projectId);
    if (!project || Date.now() - Date.parse(project.visitedAt ?? '') < 10 * 60_000) return;
    const patch = (visitedAt: string | undefined) =>
      client.setQueryData<ProjectList>(keys.projects(), old =>
        old ? { ...old, items: old.items.map(p => (p.id === projectId ? { ...p, visitedAt } : p)) } : old,
      );
    patch(new Date().toISOString());
    api(`/api/projects/${encodeURIComponent(projectId)}/preference`, {
      method: 'PUT',
      body: { visit: true },
    }).catch(() => patch(project.visitedAt)); // 記不到不影響使用，下次進來再記
  }, [client, projectId, loaded]);
}
