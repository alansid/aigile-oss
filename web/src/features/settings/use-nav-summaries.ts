// 專案設定左欄每一項右邊的摘要（照舊版：幾個程式庫、幾人、幾步…）
import { useQuery } from '@tanstack/react-query';
import { api } from '../../shared/api/api';
import { useParticipants, useProjects } from '../../shared/api/queries';
import { L } from '../../shared/i18n';
import { memberIn } from '../../shared/permissions/members';

type Project = { repo?: unknown; repositories?: unknown[] };
type Workflow = { flowV2?: boolean; flows: { steps: unknown[] }[] };
type Review = { flow?: { steps: unknown[] }; settings: { cards: string } };
type Templates = { templates: { enabled?: boolean }[] };
type Models = { connections: unknown[] };
type Knowledge = { aiId?: string | null; candidates: { participantId: string; name: string }[] };

const count = (n: number, zh: string, en: string) => L(`${n} ${zh}`, `${n} ${en}${n === 1 ? '' : 's'}`);

/** 60 秒內換分頁沿用上次的，不把每個設定重讀 */
function useSummary<T>(projectId: string, path: string, enabled = true) {
  return useQuery({
    queryKey: ['settings-summary', projectId, path],
    queryFn: () => api<T>(`/api/projects/${encodeURIComponent(projectId)}${path}`),
    staleTime: 60_000,
    enabled,
  }).data;
}

export function useNavSummaries(projectId: string, project: Project | undefined): Record<string, string> {
  const people = useParticipants().data ?? [];
  const adminId = useProjects().data?.adminId;
  const workflow = useSummary<Workflow>(projectId, '/workflow');
  const review = useSummary<Review>(projectId, '/review-settings');
  const templates = useSummary<Templates>(projectId, '/card-templates');
  const models = useSummary<Models>(projectId, '/model-connections');
  const kb = useSummary<Knowledge>(projectId, '/kb/settings');
  const ext = useSummary<Models>(projectId, '/flow-ext', workflow?.flowV2 === true);
  if (!project) return {};

  const members = people.filter(
    p =>
      !['disabled', 'deleted'].includes(p.status ?? '') &&
      p.memberType !== 'system' &&
      memberIn(p, projectId, adminId),
  ).length;
  const out: Record<string, string> = {
    repositories: count(project.repositories?.length ?? Number(!!project.repo), '個', 'repo'),
    membership: L(`${members} 人`, `${members} ${members === 1 ? 'person' : 'people'}`),
  };
  if (workflow)
    out.workflow = count(
      workflow.flows.reduce((n, f) => n + f.steps.length, 0),
      '步',
      'step',
    );
  if (review) {
    const n = review.flow?.steps.length;
    out.review = review.flow
      ? n
        ? L(`在流程設 · ${n} 步要審`, `In the flow · ${n} to review`)
        : L('在流程設 · 不審', 'In the flow · Off')
      : ({ off: L('不審', 'Off'), code: L('程式卡', 'Code cards'), all: L('全部', 'All cards') }[
          review.settings.cards
        ] ?? '');
  }
  if (templates)
    out.templates = count(templates.templates.filter(x => x.enabled !== false).length, '個', 'template');
  if (models) out.models = count(models.connections.length, '組模型', 'model set');
  if (kb)
    out.knowledge = kb.candidates.find(c => c.participantId === kb.aiId)?.name || L('不自動整理', 'Off');
  if (ext) {
    const n = ext.connections.length;
    out.automation = L(`${n} 連線`, `${n} ${n === 1 ? 'connection' : 'connections'}`);
  }
  return out;
}
