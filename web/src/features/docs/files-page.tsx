import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import { useState } from 'react';
import { useProjects } from '../../shared/api/queries';
import type { Me } from '../../shared/api/types';
import { L, t } from '../../shared/i18n';
import './files.css';
import { AttachmentsTab } from './components/attachments-tab';
import { DocsTab } from './components/docs-tab';
import { KbTab } from './components/kb-tab';
import { isAdminOf } from '../../shared/permissions/members';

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
  const isAdmin = isAdminOf(projQ.data, me.participantId);

  const { search } = useLocation();
  const [tab, setTab] = useState<FilesTabKey>(() =>
    new URLSearchParams(search).get('tab') === 'kb' ? 'kb' : 'docs',
  );
  const activeTab: FilesTabKey = hasProject ? tab : 'att';

  const topBar = document.getElementById('tb-page');
  const tabs = (desktop: boolean) => (
    <div className="seg-scope" role="tablist" aria-label={L('文件分頁', 'Files tabs')}>
      {(
        [
          ['kb', L('📚 知識庫', '📚 Knowledge base')],
          ['docs', t('專案文件')],
          ['att', L('訊息附件', 'Message attachments')],
        ] as const
      ).map(([key, label]) => (
        <button
          key={key}
          type="button"
          role="tab"
          data-tb-files-tab={desktop ? key : undefined}
          data-files-tab={!desktop ? key : undefined}
          aria-selected={activeTab === key}
          aria-pressed={activeTab === key}
          onClick={() => setTab(key)}
        >
          {label}
        </button>
      ))}
    </div>
  );
  return (
    <div className="files-page stack" data-testid="files-page">
      {hasProject &&
        topBar &&
        createPortal(
          <div className="files-desktop-tools">
            {tabs(true)}
            {activeTab === 'att' && (
              <button
                type="button"
                className="btn small"
                onClick={() => document.getElementById('att-file-input')?.click()}
              >
                {t('上傳')}
              </button>
            )}
          </div>,
          topBar,
        )}
      {hasProject && (
        <div className="files-mobile-tools">
          {activeTab === 'kb' ? (
            <p className="muted small">{t('AI 整理的知識頁，和知識庫文件原文一起搜')}</p>
          ) : activeTab === 'docs' ? (
            <p className="muted small">{t('{0} 的共用文件，不會自動刪除', { 0: projectName })}</p>
          ) : null}
          {tabs(false)}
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
          defaultTtlHours={me.fileTtlHours}
          isAdmin={isAdmin}
          onGoAdminAudit={onGoAdminAudit}
        />
      )}
    </div>
  );
}
