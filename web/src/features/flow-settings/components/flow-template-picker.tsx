// PLAT-662：流程編輯器的新版範本（開發流程完整／快速、部屬流程）與「從其他專案複製」。
// 只拿伺服器產的草稿放進編輯器，按儲存才存；專案沒有的角色換成替代角色並提示。
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../../shared/api/api';
import { useProjects } from '../../../shared/api/queries';
import { L, lang, t } from '../../../shared/i18n';
import { Select } from '../../../shared/ui/select';
import { toast } from '../../../shared/ui/toast';
import type { WorkflowFlowConfig } from '../types';

interface TemplateInfo {
  id: string;
  name: string;
  nameEn: string;
  steps: number;
  notes: Array<{ role: string; use: string }>;
}
interface Draft {
  flows: WorkflowFlowConfig[];
  notes: Array<{ role: string; use: string }>;
}

export function FlowTemplatePicker({
  project,
  hasFlows,
  onApply,
}: {
  project: string;
  hasFlows: boolean;
  onApply: (flows: WorkflowFlowConfig[], replace: boolean) => void;
}) {
  const base = `/api/projects/${encodeURIComponent(project)}/workflow/templates`;
  const templates = useQuery({
    queryKey: ['flow-templates', project] as const,
    queryFn: () => api<{ items: TemplateInfo[] }>(base),
    staleTime: 60_000,
  });
  const projects = useProjects().data?.items ?? [];
  const [replace, setReplace] = useState(!hasFlows);
  const [from, setFrom] = useState('');
  const [notes, setNotes] = useState<Draft['notes']>([]);
  const [busy, setBusy] = useState(false);

  async function apply(body: Record<string, unknown>) {
    setBusy(true);
    try {
      const draft = await api<Draft>(`${base}/draft`, { method: 'POST', body: { ...body, lang: lang() } });
      onApply(draft.flows, replace || !hasFlows);
      setNotes(draft.notes);
      toast(t('範本放進編輯器了，按儲存才會生效'));
    } catch (err) {
      toast((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const items = templates.data?.items ?? [];
  const others = projects.filter(p => !p.archived && p.id !== project);
  return (
    <section className="wf-template-picker stack" data-testid="flow-template-picker">
      <b>{L('套用範本', 'Use a template')}</b>
      <div className="row wrap">
        {items.map(tpl => (
          <button
            key={tpl.id}
            type="button"
            className="btn small"
            data-flow-template={tpl.id}
            disabled={busy}
            onClick={() => void apply({ templates: [tpl.id] })}
          >
            {lang() === 'en' ? tpl.nameEn : tpl.name}
          </button>
        ))}
        {!!items.length && (
          <button
            type="button"
            className="btn small"
            data-flow-template="dev-full+deploy"
            disabled={busy}
            onClick={() => void apply({ templates: ['dev-full', 'deploy'] })}
          >
            {L('開發（完整）＋部屬', 'Development (Full) + Deploy')}
          </button>
        )}
      </div>
      {!!others.length && (
        <div className="row wrap">
          <Select
            label={L('從其他專案複製', 'Copy from another project')}
            value={from}
            options={[
              { value: '', label: L('從其他專案複製流程…', 'Copy a workflow from another project…') },
              ...others.map(p => ({ value: p.id, label: p.name, keep: true })),
            ]}
            onChange={setFrom}
          />
          <button
            type="button"
            className="btn small"
            data-flow-copy=""
            disabled={busy || !from}
            onClick={() => void apply({ from })}
          >
            {L('複製', 'Copy')}
          </button>
        </div>
      )}
      {hasFlows && (
        <label className="small flow-chk">
          <input type="checkbox" checked={replace} onChange={e => setReplace(e.target.checked)} />
          <span>
            {L('取代現在的流程（不勾＝加在後面）', 'Replace the current flows (unchecked = add after them)')}
          </span>
        </label>
      )}
      {notes.map(n => (
        <p key={n.role} className="muted small" data-flow-template-note={n.role}>
          {L(
            `這個專案還沒有 ${n.role} 角色，先由 ${n.use} 代做；有人擔任後再改。`,
            `This project has no ${n.role} role yet; ${n.use} stands in for now.`,
          )}
        </p>
      ))}
    </section>
  );
}
