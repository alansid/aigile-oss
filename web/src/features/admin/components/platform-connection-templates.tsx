import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../../shared/api/api';
import { L, t } from '../../../shared/i18n';
import type { FlowTemplate } from '../../flow-settings/components/automation/types';
import { FlowTemplatesTab, type TemplateEditing } from '../../flow-settings/components/flow-templates-tab';

const endpoint = '/api/flow-ext/templates';

export function PlatformConnectionTemplates() {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<TemplateEditing | null>(null);
  const query = useQuery({
    queryKey: ['admin', 'platform-connection-templates'],
    queryFn: () => api<{ items: FlowTemplate[] }>(endpoint),
    enabled: open,
  });

  return (
    <section className="pm-card pm-pad">
      <h3>{L('全平台連線範本', 'Platform connection templates')}</h3>
      <div data-platform-templates="">
        {!open && (
          <button type="button" className="btn small" onClick={() => setOpen(true)}>
            {L('管理範本', 'Manage templates')}
          </button>
        )}
        {open && query.isPending && <p className="muted">{t('載入中…')}</p>}
        {open && query.error && (
          <p className="error" role="alert">
            {query.error.message}{' '}
            <button type="button" className="btn small" onClick={() => void query.refetch()}>
              {L('重試', 'Retry')}
            </button>
          </p>
        )}
        {open && query.data && (
          <>
            <button
              type="button"
              className="btn small primary"
              onClick={() => setEditing({ template: null, isEdit: false })}
            >
              {L('＋ 新增全平台範本', '+ Add platform template')}
            </button>
            <FlowTemplatesTab
              endpoint={endpoint}
              own="platform"
              templates={query.data.items}
              editing={editing}
              onEditing={setEditing}
              onSaved={() => query.refetch()}
            />
          </>
        )}
      </div>
    </section>
  );
}
