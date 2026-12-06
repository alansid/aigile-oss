// 設定乙查詢與寫入 hooks（團隊頁、成員角色、加入申請、邀請、裝置、個人設定、技能庫與同步、AI 表單／雲端模型）
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../shared/api/api';
import { lang } from '../../shared/i18n';
import { keys } from '../../shared/api/keys';
import { toast } from '../../shared/ui/toast';
import type {
  CloudModelConfig,
  DeviceItem,
  InviteResult,
  JoinRequestItem,
  JoinableProject,
  MemberIntro,
  RoleTemplateDef,
  SkillSyncItem,
  SkillTemplateItem,
  SkillsLibraryResponse,
  TeamStatusResponse,
} from './types';

export function useTeamStatus(project: string) {
  const qs = project === 'cross' ? '' : `?project=${encodeURIComponent(project)}`;
  return useQuery({
    queryKey: [...keys.team(), project] as const,
    queryFn: () => api<TeamStatusResponse>(`/api/team-status${qs}`),
    staleTime: 30_000,
  });
}

export function useMemberIntros(project: string | null) {
  return useQuery({
    queryKey: ['member-intros', project ?? ''] as const,
    queryFn: () =>
      api<{ members: MemberIntro[]; leaderNames: string[] }>(
        `/api/projects/${encodeURIComponent(project!)}/member-intros`,
      ),
    enabled: !!project,
    staleTime: 30_000,
  });
}

export function useUpdateMemberIntro(project: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, role, responsibility }: { id: string; role: string; responsibility: string }) =>
      api(`/api/projects/${encodeURIComponent(project)}/member-intros/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: { role, responsibility },
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['member-intros', project] });
      void queryClient.invalidateQueries({ queryKey: keys.participants() });
    },
    onError: (err: Error) => toast(err.message),
  });
}

export function useJoinableProjects(enabled = true) {
  return useQuery({
    queryKey: ['joinable-projects'] as const,
    queryFn: async () => (await api<{ items: JoinableProject[] }>('/api/joinable-projects')).items,
    enabled,
    staleTime: 30_000,
  });
}

export function useJoinRequests(project = '') {
  const qs = project ? `?project=${encodeURIComponent(project)}` : '';
  return useQuery({
    queryKey: [...keys.joinRequests(), project] as const,
    queryFn: async () => (await api<{ items: JoinRequestItem[] }>(`/api/join-requests${qs}`)).items,
    staleTime: 15_000,
  });
}

export function useDevices(enabled = true) {
  return useQuery({
    queryKey: ['my-devices'] as const,
    queryFn: async () => (await api<{ items: DeviceItem[] }>('/api/devices')).items,
    enabled,
    staleTime: 15_000,
  });
}

export function useCreateInvite() {
  return useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api<InviteResult>('/api/invites', { method: 'POST', body }),
    onError: (err: Error) => toast(err.message),
  });
}

export function useSkillsLibrary(enabled = true) {
  return useQuery({
    queryKey: ['skills-library'] as const,
    queryFn: () => api<SkillsLibraryResponse>('/api/skills'),
    enabled,
    staleTime: 30_000,
  });
}

export function useSkillTemplates(enabled = true) {
  return useQuery({
    queryKey: ['skill-templates', 'full'] as const,
    queryFn: async () =>
      (await api<{ items: SkillTemplateItem[] }>(`/api/skill-templates?lang=${lang()}`)).items,
    enabled,
    staleTime: 60_000,
  });
}

export function useSkillSyncs(enabled = true) {
  return useQuery({
    queryKey: ['skill-syncs'] as const,
    queryFn: async () => (await api<{ items: SkillSyncItem[] }>('/api/skill-sync')).items,
    enabled,
    staleTime: 15_000,
  });
}

export function useRoleTemplates(enabled = true) {
  return useQuery({
    queryKey: ['role-templates'] as const,
    queryFn: () =>
      api<{ items: RoleTemplateDef[]; fields: Array<{ key: string; label: string }> }>('/api/roles'),
    enabled,
    staleTime: 60_000,
  });
}

export function useCloudModels(enabled = true) {
  return useQuery({
    queryKey: ['cloud-models'] as const,
    queryFn: async () => (await api<{ items: CloudModelConfig[] }>('/api/cloud-ai/options')).items,
    enabled,
    staleTime: 30_000,
  });
}
