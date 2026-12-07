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
      launcher: bad && last?.launcherName ? { ...l, launcherName: last.launcherName } : l,
      openedAt: Date.parse(opened || l?.runningSince || '') || 0,
      launchError:
        last?.detail === 'launcher_update_required'
          ? last.detail
          : bad
            ? last.status === 'timeout'
              ? 'confirmation_timeout'
              : last.status === 'offline'
                ? 'launcher_offline'
                : last.detail || 'launch_failed'
            : '',
      launchErrorStatus: last?.status ?? '',
      launchErrorAt: last?.finishedAt || last?.createdAt || '',
      otherComputers: l?.registered
        ? launcher.launchers.filter(x => x.ais?.some(a => a.aiId === ai.participantId)).length - 1
        : 0,
    };
  });
}
