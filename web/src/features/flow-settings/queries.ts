// 流程設定查詢與寫入 hooks（流程定義、自動化連線／腳本／投遞紀錄、程式庫）
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../shared/api/api';
import { toast } from '../../shared/ui/toast';
import type { ProjectWorkflowConfig, WorkflowRepoConfig } from './types';

export function useWorkflowConfig(project: string | null) {
  return useQuery({
    queryKey: ['workflow-config', project ?? ''] as const,
    queryFn: () => api<ProjectWorkflowConfig>(`/api/projects/${encodeURIComponent(project!)}/workflow`),
    enabled: !!project,
    staleTime: 30_000,
  });
}

export function useSaveWorkflowConfig(project: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: ProjectWorkflowConfig) =>
      api<ProjectWorkflowConfig>(`/api/projects/${encodeURIComponent(project)}/workflow`, {
        method: 'PUT',
        body,
      }),
    onSuccess: data => {
      queryClient.setQueryData<ProjectWorkflowConfig>(['workflow-config', project], previous => ({
        ...previous,
        ...data,
      }));
      void queryClient.invalidateQueries({ queryKey: ['project-workflow', project] });
    },
    onError: (err: Error) => toast(err.message),
  });
}

export function useSaveWorkflowRepos(project: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (items: WorkflowRepoConfig[]) =>
      api(`/api/projects/${encodeURIComponent(project)}/repo`, {
        method: 'PUT',
        body: { items },
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['workflow-config', project] });
    },
    onError: (err: Error) => toast(err.message),
  });
}
