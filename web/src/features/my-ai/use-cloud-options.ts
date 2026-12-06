// 雲端 AI 能建在哪些專案、有哪些模型
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../shared/api/api';
import { keys } from '../../shared/api/keys';

interface CloudProject {
  project: string;
  name: string;
  canCreate?: boolean;
  choices: { connectionId: string; connectionName: string; model: string; private?: boolean }[];
}
export interface CloudOptions {
  loaded: boolean;
  canCreate: boolean;
  projects: CloudProject[];
}
export interface CloudPick {
  current: CloudProject | undefined;
  choice: number;
  setProject: (id: string) => void;
  setChoice: (index: number) => void;
}

export function useCloudOptions(enabled: boolean, here: string | null) {
  const query = useQuery({
    queryKey: keys.cloudOptions(),
    queryFn: () => api<{ canCreate?: boolean; projects?: CloudProject[] }>('/api/cloud-ai/options'),
    enabled,
    retry: false,
  });
  // 只能建在自己負責的專案（管理員每個專案都行）
  const projects = (query.data?.projects ?? []).filter(p => p.canCreate);
  const options: CloudOptions = {
    loaded: !query.isPending,
    canCreate: !!query.data?.canCreate,
    projects,
  };
  const [project, setProject] = useState('');
  const [choice, setChoice] = useState(0);
  const current =
    projects.find(p => p.project === project) ??
    projects.find(p => p.project === here) ??
    projects.find(p => p.choices.length) ??
    projects[0];
  const pick: CloudPick = {
    current,
    choice,
    setChoice,
    setProject: id => {
      setProject(id);
      setChoice(0);
    },
  };
  return { options, pick };
}
