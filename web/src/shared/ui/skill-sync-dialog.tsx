// 技能同步清單（舊版 openSkillSync）：依專案分段，每隻 AI 一列
import { useState } from 'react';
import { api } from '../api/api';
import { L, t } from '../i18n';
import { confirmDialog } from './confirm';
import { Modal } from './modal';
import { SkillViewer } from './skill-viewer';
import { SyncAllow } from './skill-sync-allow';
import { needsSync, PENDING, sections, unique, type SyncAi } from './skill-sync-model';
import { SyncRow } from './skill-sync-rows';
import { toast } from './toast';
import { useSkillSync } from './use-skill-sync';

interface Issued {
  participantId: string;
  name: string;
  token: string;
  expiresAt: string;
}
interface Props {
  /** 打開就同步這幾隻（含腳本的先列出來允許） */
  run?: string[];
  projects: string[];
  /** 從某個專案進來：先只列那個專案，可以再按「看全部專案」 */
  scope?: string | null;
  projectName: (id: string) => string;
  onReissued: (issued: Issued) => void;
  onClose: () => void;
}
const SUMMARY = [
  ['done', '已裝好', 'installed'],
  ['running', '同步中', 'syncing'],
  ['waiting', '叫醒中', 'waking'],
  ['offline', '離線（上線後自動補）', 'offline (syncs when online)'],
  ['noreply', '沒回應', 'no reply'],
  ['failed', '失敗', 'failed'],
] as const;

function summarize(all: SyncAi[], need: number, runIds: string[]) {
  const told = all.filter(
    a =>
      !a.tokenExpired &&
      (PENDING.includes(a.sync.state) ||
        a.sync.state === 'noreply' ||
        (runIds.includes(a.aiId) && ['done', 'failed'].includes(a.sync.state))),
  );
  const counts = SUMMARY.map(([key, zh, en]) => ({
    n: told.filter(a => a.sync.state === key).length,
    zh,
    en,
  })).filter(c => c.n);
  const expired = all.filter(a => a.tokenExpired && a.needs).length;
  const text = [
    need ? L(`${need} 隻要同步`, `${need} to sync`) : '',
    told.length
      ? L(
          `已通知 ${told.length} 隻：${counts.map(c => `${c.n} 隻${c.zh}`).join('、')}`,
          `${told.length} notified: ${counts.map(c => `${c.n} ${c.en}`).join(', ')}`,
        )
      : '',
    expired ? L(`${expired} 隻 Token 已過期`, `${expired} with expired tokens`) : '',
  ].filter(Boolean);
  return { text: text.join(' · '), waiting: told.filter(a => PENDING.includes(a.sync.state)).length };
}

export function SkillSyncDialog(props: Props) {
  const { run, projects, projectName, onReissued, onClose } = props;
  const sync = useSkillSync(run, props.scope);
  const [unscoped, setUnscoped] = useState(false);
  const scope = !unscoped && props.scope && projects.includes(props.scope) ? props.scope : null;
  const [looking, setLooking] = useState('');
  const items = sync.items ?? [];
  const parts = sections(items, scope ? [scope] : projects);
  const others = !!scope && sections(items, projects).some(p => p.project !== scope);
  const all = unique(parts.flatMap(p => p.rows));
  const need = unique(parts.flatMap(p => p.rows.filter(needsSync)));
  const needProjects = parts.filter(p => p.rows.some(needsSync)).length;
  const summary = summarize(all, need.length, sync.runIds);

  async function reissue(ai: SyncAi) {
    const ok = await confirmDialog({
      title: t('重發 Token？'),
      confirmText: t('重發'),
      message: L(
        `重發後，${ai.name} 目前的 Token 會立即失效，需要把新 Token 換給它；換好後再按同步。`,
        `${ai.name}'s current token stops working right away. Give it the new one, then sync again.`,
      ),
    });
    if (!ok) return;
    try {
      onReissued(await api(`/api/my-ais/${encodeURIComponent(ai.aiId)}/reissue`, { method: 'POST' }));
      onClose();
    } catch (e) {
      toast((e as Error).message);
    }
  }
  const go = (ids: string[], project: string | null) => void sync.start(items, ids, project);

  return (
    <Modal title={t('技能同步')} size="narrow" onClose={onClose}>
      <p className="muted small">
        {t('依專案分段，每隻 AI 一列。按同步會私訊叫醒 AI，結果自動顯示在這裡；只有失敗才另外私訊你。')}
      </p>
      {sync.error && <p className="error">{sync.error}</p>}
      {!sync.items && !sync.error && <p className="muted small">{t('載入中…')}</p>}
      {sync.allow && (
        <SyncAllow
          step={sync.allow}
          sending={sync.sending}
          onChange={sync.setAllow}
          onGo={allowed => void sync.send(sync.allow!.ids, allowed, sync.allow!.project)}
          onLook={setLooking}
        />
      )}
      {sync.items && !sync.allow && !all.length && (
        <p className="muted">
          {scope
            ? L(
                `你在「${projectName(scope)}」的 AI 目前沒有要裝的技能。`,
                `Your AIs in ${projectName(scope)} have no skills to install.`,
              )
            : t('你的 AI 目前沒有要裝的技能。')}
        </p>
      )}
      {!sync.allow && !!all.length && (
        <>
          <div className="sy-top">
            <span className="muted small sy-sum" role="status">
              {scope && (
                <>
                  <b>{projectName(scope)}</b>
                  {' · '}
                </>
              )}
              {L(`${all.length} 隻 AI`, `${all.length} AIs`)} · {summary.text || t('都是最新')}
            </span>
            <span className="grow" />
            {sync.sending ? (
              <button type="button" className="btn primary" data-sy-all disabled>
                {t('叫醒中…')}
              </button>
            ) : need.length ? (
              <button
                type="button"
                className="btn primary"
                data-sy-all
                onClick={() =>
                  go(
                    need.map(a => a.aiId),
                    scope,
                  )
                }
              >
                {scope
                  ? L(`同步這個專案（${need.length} 隻）`, `Sync this project (${need.length})`)
                  : L(
                      `全部同步（${needProjects} 個專案、${need.length} 隻 AI）`,
                      `Sync all (${needProjects} projects, ${need.length} AIs)`,
                    )}
              </button>
            ) : summary.waiting ? (
              <button type="button" className="btn" disabled>
                {L(`已通知 ${summary.waiting} 隻`, `${summary.waiting} notified`)}
              </button>
            ) : null}
          </div>
          {parts.map(({ project, rows }) => {
            const mine = rows.filter(needsSync).map(a => a.aiId);
            return (
              <section className="sy-pj" data-sy-pj={project} key={project}>
                <div className="sy-pj-h">
                  <b>{projectName(project)}</b>
                  <span className="muted small">{L(`${rows.length} 隻 AI`, `${rows.length} AIs`)}</span>
                  <span className="grow" />
                  {parts.length > 1 && !!mine.length && !sync.sending && (
                    <button
                      type="button"
                      className="btn small"
                      data-sy-pjgo={project}
                      onClick={() => go(mine, project)}
                    >
                      {L(`同步這個專案（${mine.length} 隻）`, `Sync this project (${mine.length})`)}
                    </button>
                  )}
                </div>
                <div className="sy-list">
                  {rows.map(ai => (
                    <SyncRow
                      key={ai.aiId}
                      ai={ai}
                      ran={sync.runIds.includes(ai.aiId)}
                      projectName={projectName}
                      onAgain={() => void sync.send([ai.aiId], [], ai.sync.scope ?? null)}
                      onReissue={() => void reissue(ai)}
                    />
                  ))}
                </div>
              </section>
            );
          })}
        </>
      )}
      {!sync.allow && others && (
        <p className="small sy-more">
          <button type="button" className="link" data-sy-unscope onClick={() => setUnscoped(true)}>
            {t('看全部專案 ›')}
          </button>
        </p>
      )}
      {looking && <SkillViewer skillId={looking} onClose={() => setLooking('')} />}
    </Modal>
  );
}
