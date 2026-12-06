// 面板跟著畫面走：開頁恢復、別區要求打開、換專案、有新通知（舊版 drawDmSide／openDm）
import { useEffect } from 'react';
import type { Me } from '../../shared/api/types';
import { clearDmRequest, requestDm, useDmRequest, type DmRequest } from '../../shared/dm-request';
import { t } from '../../shared/i18n';
import { isReadOnly } from '../../shared/permissions/members';
import { toast } from '../../shared/ui/toast';
import { isMyAi } from './dm-logic';
import { closeDmPanel, openDmPanel, takeBootDm, useDmState } from './dm-store';
import type { DmEntry } from './use-dm-entry';

export interface DmRoute {
  view: string;
  setView: (view: string) => void;
}

/** 這裡沒辦法跟它私訊時，要切到哪個專案：優先通知所在的、有開私訊的 */
function otherProject(me: Me, dm: DmEntry, request: DmRequest) {
  const ai = dm.people.find(p => p.participantId === request.aiId);
  const can = (project: string) =>
    isMyAi(ai, me.participantId) &&
    ai!.status !== 'disabled' &&
    dm.projects.mine.includes(project) &&
    (ai!.projects ?? []).includes(project) &&
    !isReadOnly(dm.list?.readOnly, ai, project);
  const candidates = [request.project, ...(ai?.projects ?? [])].filter((p): p is string => !!p);
  return { ai, to: candidates.find(p => can(p) && dm.dmOn(p)) ?? candidates.find(can) };
}

export function useDmDock(me: Me, dm: DmEntry, route: DmRoute, refreshSummary: () => unknown) {
  const { open, aiId } = useDmState();
  const request = useDmRequest();
  const { ready, entry, visible } = dm;
  const missing = !!aiId && !(visible && dm.ais.some(a => a.participantId === aiId));

  useEffect(() => {
    if (!ready || !entry) return;
    const boot = takeBootDm();
    if (boot) openDmPanel(boot.aiId);
  }, [ready, entry]);

  useEffect(() => {
    if (!ready || !open || request) return;
    if (!entry) closeDmPanel();
    else if (missing) openDmPanel(null); // 換到沒有這個 AI 的專案
  }, [ready, open, entry, missing, request]);

  useEffect(() => {
    if (!ready || !request) return;
    const here = entry && dm.hereAis.some(a => a.participantId === request.aiId);
    if (request.waitFor ? request.waitFor === route.view : here) {
      clearDmRequest();
      if (entry) openDmPanel(request.aiId, request.text);
      return;
    }
    if (request.waitFor) return;
    const { ai, to } = otherProject(me, dm, request);
    if (!to) {
      clearDmRequest();
      toast(
        ai && ai.status !== 'disabled'
          ? t(`你跟 ${ai.name} 沒有可以私訊的共同專案；這幾則可以按「已讀」清掉`)
          : t('這隻 AI 已停用或不在了；這幾則可以按「已讀」清掉'),
      );
      return;
    }
    requestDm({ ...request, waitFor: to });
    if (to !== route.view) {
      route.setView(to);
      toast(t(`已切到「${dm.projects.name(to)}」打開私訊`));
    }
  });

  // 有私訊通知變動才更新清單
  useEffect(() => {
    if (entry && visible) void refreshSummary();
    // 只看通知有沒有變；換頁、換專案由查詢鍵處理
  }, [dm.noteIds]); // eslint-disable-line react-hooks/exhaustive-deps
}
