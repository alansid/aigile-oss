// 私訊面板：每頁都能開、可一直開著；手機全螢幕（舊版 #dm-panel）
import { useEffect, type RefObject } from 'react';
import type { Me } from '../../../shared/api/types';
import { t } from '../../../shared/i18n';
import { closeDmPanel, focusDmToggle, useDmState } from '../dm-store';
import { useDmSummary } from '../dm-queries';
import { useDmDock, type DmRoute } from '../use-dm-dock';
import { useDmEntry } from '../use-dm-entry';
import { DmEnable } from './dm-enable';
import { DmList } from './dm-list';
import { DmThread } from './dm-thread';

interface Props {
  me: Me;
  route: DmRoute;
  /** 桌面：面板接在頂欄下面 */
  topbar: RefObject<HTMLDivElement | null>;
}

export function DmPanel({ me, route, topbar }: Props) {
  const dm = useDmEntry(me, route.view);
  const { open, aiId, prefill, more } = useDmState();
  const summaries = useDmSummary(route.view, dm.entry && dm.visible);
  useDmDock(me, dm, route, summaries.refetch);

  useEffect(() => {
    if (!open) return;
    const bar = topbar.current;
    // 手機頂欄不顯示＝全螢幕
    const top = bar && bar.offsetParent ? Math.round(bar.getBoundingClientRect().bottom) : 0;
    document.documentElement.style.setProperty('--dmp-top', `${top}px`);
    document.body.classList.add('dm-open');
    return () => document.body.classList.remove('dm-open');
  }, [open, topbar]);

  if (!open || !dm.entry) return null;
  const ai = dm.visible ? dm.ais.find(a => a.participantId === aiId) : undefined;

  return (
    <aside
      id="dm-panel"
      className="dm-panel"
      data-testid="dm-panel"
      aria-label={t('私訊')}
      onKeyDown={e => {
        // 彈窗裡的 Esc（提案、確認框）不歸面板
        if (e.key !== 'Escape' || e.defaultPrevented || !e.currentTarget.contains(e.target as Node)) return;
        e.preventDefault();
        closeDmPanel();
        focusDmToggle();
      }}
    >
      <div className="dmp-head">
        <b>{t('私訊')}</b>
        <button
          type="button"
          className="icon-btn"
          data-dm-close
          aria-label={t('收起私訊')}
          onClick={() => {
            closeDmPanel();
            focusDmToggle();
          }}
        >
          ×
        </button>
      </div>
      <div id="dm-box" className="dmp-body">
        {!dm.visible ? (
          <DmEnable dm={dm} project={route.view} />
        ) : ai ? (
          <DmThread
            key={`${route.view}:${ai.participantId}`}
            ai={ai}
            meId={me.participantId}
            human={dm.human}
            project={route.view}
            prefill={prefill}
            myProjects={dm.projects.mine}
          />
        ) : dm.ais.length ? (
          <DmList ais={dm.ais} summaries={summaries.data ?? new Map()} unread={dm.unread} more={more} />
        ) : (
          <div className="dm-empty-page">
            <p className="muted">{t('你在這個專案沒有自己的 AI。')}</p>
          </div>
        )}
      </div>
    </aside>
  );
}
