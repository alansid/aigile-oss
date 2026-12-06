import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api } from '../../../../shared/api/api';
import { keys } from '../../../../shared/api/keys';
import { L } from '../../../../shared/i18n';
import { toast } from '../../../../shared/ui/toast';
import type { ProjectWorkflowConfig } from '../../../flow-settings/types';

interface FlowWarning {
  flowId: string;
  flowName: string;
  types: string[];
  canApply: boolean;
  dismissed?: boolean;
}

type Defaults = Pick<ProjectWorkflowConfig, 'mode' | 'typeDefaults'>;

interface Applied {
  name: string;
  previous: Defaults;
  revision: ProjectWorkflowConfig['revision'];
}

function nextDefaults(config: ProjectWorkflowConfig, warning: FlowWarning): Defaults {
  const typeDefaults = { ...config.typeDefaults };
  if (config.mode !== 'configured') {
    for (const type of ['工作', '阻塞']) {
      if (
        !warning.types.includes(type) &&
        !Object.hasOwn(typeDefaults, type) &&
        config.flows.some(flow => !flow.emergency && (flow.isDefault || flow.cardTypes.includes(type)))
      ) {
        typeDefaults[type] = null;
      }
    }
  }
  for (const type of warning.types) typeDefaults[type] = warning.flowId;
  return { mode: 'configured', typeDefaults };
}

export function BoardFlowWarning({ project, slug }: { project: string; slug: string }) {
  const client = useQueryClient();
  const projectPath = `/api/projects/${encodeURIComponent(project)}`;
  const path = `${projectPath}/flow-warning`;
  const workflowPath = `${projectPath}/workflow`;
  const queryKey = [...keys.projects(), project, 'flow-warning'];
  const { data } = useQuery({
    queryKey,
    queryFn: () => api<{ warning: FlowWarning | null }>(path),
    staleTime: 60_000,
    retry: false,
  });
  const warning = data?.warning;
  const [applied, setApplied] = useState<Applied | null>(null);
  useEffect(() => {
    if (!applied) return;
    const timer = setTimeout(() => setApplied(null), 10_000);
    return () => clearTimeout(timer);
  }, [applied]);

  const action = useMutation({
    mutationFn: async (operation: 'apply' | 'dismiss' | 'undo') => {
      if (operation === 'dismiss') {
        await api(path, { method: 'PUT', body: { off: true } });
        return null;
      }
      const config = await api<ProjectWorkflowConfig>(workflowPath);
      if (operation === 'undo' && (!applied || config.revision !== applied.revision)) {
        toast(L('流程又被改過了，沒有復原', 'The workflow changed again, so nothing was undone'));
        return null;
      }
      if (operation === 'apply' && !warning) return null;
      const next = operation === 'apply' ? nextDefaults(config, warning!) : applied!.previous;
      const body = { ...config, mode: next.mode, baseRevision: config.revision };
      for (const key of ['flowV2', 'textContext', 'canEditFlows', 'reviewCandidates'] as const) {
        delete (body as Partial<Record<typeof key, unknown>>)[key];
      }
      if (next.typeDefaults && Object.keys(next.typeDefaults).length) body.typeDefaults = next.typeDefaults;
      else delete body.typeDefaults;
      const saved = await api<ProjectWorkflowConfig>(workflowPath, { method: 'PUT', body });
      return operation === 'apply'
        ? {
            name: warning!.flowName,
            previous: { mode: config.mode, typeDefaults: config.typeDefaults },
            revision: saved.revision,
          }
        : null;
    },
    onSuccess: result => {
      setApplied(result);
      return client.invalidateQueries({ queryKey: keys.projects() });
    },
    onError: (error: Error) => toast(error.message),
  });

  if (applied) {
    return (
      <div className="flow-nowarn ok" data-flow-applied role="status">
        <span className="flow-nowarn-text">
          {L(`新卡會走「${applied.name}」`, `New cards follow "${applied.name}"`)}
        </span>
        <button
          type="button"
          className="flow-nowarn-link"
          data-fw-undo
          disabled={action.isPending}
          onClick={() => action.mutate('undo')}
        >
          {L('復原', 'Undo')}
        </button>
      </div>
    );
  }
  if (!warning || warning.dismissed) return null;
  return (
    <div className={warning.canApply ? 'flow-nowarn' : 'flow-nowarn info'} data-flow-nowarn>
      <span aria-hidden="true">{warning.canApply ? '⚠' : 'ⓘ'}</span>
      <div className="flow-nowarn-text">
        <b>{L(`「${warning.flowName}」目前不會套到任何卡`, `No card follows "${warning.flowName}" yet`)}</b>
        <div className="small">
          {warning.canApply
            ? L('新卡都是「不走流程」', 'New cards use no flow')
            : L(
                '要請管理員或專案負責人到流程設定套用',
                'Ask an admin or the project lead to apply it in workflow settings',
              )}
        </div>
      </div>
      {warning.canApply && (
        <>
          <button
            type="button"
            className="btn small primary"
            data-fw="apply"
            disabled={action.isPending}
            onClick={() => action.mutate('apply')}
          >
            {L('套用到新卡', 'Apply to new cards')}
          </button>
          <Link className="small" to={`/p/${encodeURIComponent(slug)}/settings/workflow`}>
            {L('流程設定', 'Workflow settings')} ›
          </Link>
          <button
            type="button"
            className="flow-nowarn-link"
            data-fw="off"
            disabled={action.isPending}
            aria-label={L('新卡本來就不走流程', 'New cards don’t use a flow')}
            onClick={() => action.mutate('dismiss')}
          >
            ×
          </button>
        </>
      )}
    </div>
  );
}
