// 名單（/api/my-ais）配上啟動器狀態（/api/launcher）
import type { LauncherInfo, MyAiItem } from './types.ts';

export function mergeAis(items: MyAiItem[], launcher: LauncherInfo | undefined, failed: boolean) {
  return items.map((ai): MyAiItem => {
    if (!launcher)
      return { ...ai, openedAt: 0, launcherLoading: !failed, launcherFailed: failed && !ai.cloud };
    const l = launcher.ais[ai.participantId];
    const last = launcher.logs.find(j => j.aiId === ai.participantId);
    const opened = launcher.logs.find(j => l?.window?.jobIds?.includes(j.id))?.finishedAt;
    const bad = !!last && ['refused', 'offline', 'timeout'].includes(last.status);
    return {
      ...ai,
      launcher: l,
      openedAt: Date.parse(opened || l?.runningSince || '') || 0,
      launchError:
        last?.detail === 'launcher_update_required' ? last.detail : bad ? last.detail || 'launch_failed' : '',
      otherComputers: l?.registered
        ? launcher.launchers.filter(x => x.ais?.some(a => a.aiId === ai.participantId)).length - 1
        : 0,
    };
  });
}
