// 兩區以上都要的查詢
import { useQuery } from '@tanstack/react-query';
import { secondaryWorkspace } from '../auth/store';
import { api } from './api';
import { keys } from './keys';
import type { Participant, ProjectList } from './types';

export const useProjects = () =>
  useQuery({
    queryKey: keys.projects(),
    queryFn: () => api<ProjectList>('/api/projects'),
    staleTime: 60_000,
  });

async function fetchParticipants() {
  if (!secondaryWorkspace) return (await api<{ items: Participant[] }>('/api/participants')).items;
  return (await api<{ members: Participant[] }>('/api/roster')).members;
}
export const useParticipants = () =>
  useQuery({ queryKey: keys.participants(), queryFn: fetchParticipants, staleTime: 60_000 });
