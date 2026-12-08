import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../../shared/api/api';
import { L } from '../../../shared/i18n';
import type { FlowStepAutoConfig, WorkflowStepConfig } from '../types';
import { ConnectionDialog } from './automation/connection-dialog';
import type { FlowAutomationResponse } from './automation/types';

export function WorkflowStepConnection({
  project,
  step,
  onChange,
}: {
  project: string;
  step: WorkflowStepConfig;
  onChange: (patch: Partial<WorkflowStepConfig>) => void;
}) {
  const [open, setOpen] = useState(false);
  const client = useQueryClient();
  const base = `/api/projects/${encodeURIComponent(project)}/flow-ext`;
  const key = ['flow-ext', project];
  const { data, isError } = useQuery({ queryKey: key, queryFn: () => api<FlowAutomationResponse>(base) });
  const current = step.auto?.type === 'api' ? step.auto.conn : undefined;
  const connection = data?.connections.find(item => item.id === current);

  function bind(next: FlowAutomationResponse) {
    client.setQueryData(key, next);
    if (!next.created) return;
    const auto: FlowStepAutoConfig = {
      type: 'api',
      conn: next.created,
      reply: step.auto?.reply ?? 'status',
      retry: step.auto?.retry ?? 1,
      timeoutMin: step.auto?.timeoutMin ?? 60,
      fail: step.auto?.fail ?? { kind: 'lead' },
    };
    onChange({ auto });
    setOpen(false);
  }

  return (
    <section className="stack" aria-label={L('或交給自動', 'Or run it automatically')}>
      {current && (
        <p data-auto-connection={current}>
          {L('自動步驟', 'Automatic step')} · {connection?.name ?? current}
        </p>
      )}
      {data?.canManage && (
        <div className="row">
          <button
            type="button"
            className="btn small"
            data-c="connection-template"
            onClick={() => setOpen(true)}
          >
            {L('＋ 用範本建一條新的…', '+ Add from a template…')}
          </button>
          {current && (
            <button type="button" className="link" onClick={() => onChange({ auto: null })}>
              {L('解除綁定', 'Unbind')}
            </button>
          )}
        </div>
      )}
      {isError && <p role="alert">{L('無法載入連線範本', 'Could not load connection templates')}</p>}
      {open && data && (
        <ConnectionDialog
          base={base}
          data={data}
          flows={[]}
          forStep={{ name: step.name }}
          onClose={() => setOpen(false)}
          onSaved={bind}
        />
      )}
    </section>
  );
}
