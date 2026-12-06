import { useState } from 'react';
import { useProjects } from '../../shared/api/queries';
import type { Me } from '../../shared/api/types';
import { L } from '../../shared/i18n';
import { AttachmentsTab } from './components/attachments-tab';
import { DocsTab } from './components/docs-tab';
import { KbTab } from './components/kb-tab';

type FilesTabKey = 'kb' | 'docs' | 'att';

export function FilesPage({
  me,
  projectId,
  onOpenCard,
  onGoAdminAudit,
  onGoKbSettings,
}: {
  me: Me;
  projectId: string | null;
  onOpenCard: (cardId: string) => void;
  onGoAdminAudit?: () => void;
  onGoKbSettings?: (projectId: string) => void;
}) {
  const projQ = useProjects();
  const projects = projQ.data?.items ?? [];
  const hasProject = !!projectId && projects.some(p => p.id === projectId);
  const projectName = projects.find(p => p.id === projectId)?.name ?? projectId ?? '';
  const isAdmin = projQ.data?.adminId === me.participantId;
  const isLeader = !!projectId && (projQ.data?.leaders?.[projectId] ?? []).includes(me.participantId);

  const [tab, setTab] = useState<FilesTabKey>(hasProject ? 'kb' : 'att');
  const activeTab: FilesTabKey = hasProject ? tab : 'att';
  const canKbSettings = hasProject && activeTab === 'kb' && (isAdmin || isLeader) && !!onGoKbSettings;

  return (
    <div className="files-page stack" data-testid="files-page">
      {hasProject && (
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
          <p className="muted small" style={{ margin: 0 }}>
            {activeTab === 'kb'
              ? L('AI 整理的知識頁，和知識庫文件原文一起搜', 'AI-curated KB pages and source text search')
              : activeTab === 'docs'
                ? L(
                    `${projectName} 的共用文件，不會自動刪除`,
                    `Shared docs for ${projectName} (never auto-deleted)`,
                  )
                : L('對話裡上傳的訊息附件', 'Attachments uploaded in messages')}
          </p>
          <div className="row" style={{ gap: 8, alignItems: 'center' }}>
            <div className="seg-scope" role="tablist" aria-label={L('文件分頁', 'Files tabs')}>
              {(
                [
                  ['kb', L('📚 知識庫', '📚 Knowledge base')],
                  ['docs', L('專案文件', 'Project docs')],
                  ['att', L('訊息附件', 'Attachments')],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  role="tab"
                  data-files-tab={k}
                  aria-selected={activeTab === k}
                  aria-pressed={activeTab === k}
                  onClick={() => setTab(k)}
                >
                  {label}
                </button>
              ))}
            </div>
            {canKbSettings && projectId && (
              <button
                type="button"
                className="btn icon ph-gear"
                data-pset={projectId}
                aria-label={L('知識庫整理 AI 設定', 'KB curation AI settings')}
                title={L('知識庫整理 AI 設定', 'KB curation AI settings')}
                onClick={() => onGoKbSettings?.(projectId)}
              >
                ⚙
              </button>
            )}
          </div>
        </div>
      )}

      {activeTab === 'kb' && projectId && (
        <KbTab
          projectId={projectId}
          projectName={projectName}
          onGoDocs={() => setTab('docs')}
          onOpenCard={onOpenCard}
          onGoKbSettings={onGoKbSettings ? () => onGoKbSettings(projectId) : undefined}
        />
      )}
      {activeTab === 'docs' && projectId && (
        <DocsTab
          projectId={projectId}
          projectName={projectName}
          isAdmin={isAdmin}
          onGoAdminAudit={onGoAdminAudit}
        />
      )}
      {activeTab === 'att' && (
        <AttachmentsTab
          projectId={hasProject ? projectId : null}
          meId={me.participantId}
          isAdmin={isAdmin}
          onGoAdminAudit={onGoAdminAudit}
        />
      )}
    </div>
  );
}
