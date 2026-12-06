// 有技能要同步的 AI 才顯示這一條（舊版 drawSync）
import { useQuery } from '@tanstack/react-query';
import { api } from '../../../shared/api/api';
import { L, t } from '../../../shared/i18n';
import { inProject, needsSync, PENDING, type SyncAi } from '../../../shared/ui/skill-sync-model';

interface Props {
  shown: string[];
  scope: string | null;
  onOpen: (run: string[]) => void;
}

export function SyncBanner(props: Props) {
  return (
    <div id="ma-sync">
      <Banner {...props} />
    </div>
  );
}

function Banner({ shown, scope, onOpen }: Props) {
  const { data } = useQuery({
    queryKey: ['ai-skills', 'banner'] as const,
    queryFn: () => api<{ items: SyncAi[] }>('/api/skill-sync'),
  });
  const all = (data?.items ?? [])
    .filter(a => shown.includes(a.aiId))
    .map(a => (scope ? inProject(a, scope) : a))
    .filter(a => a.needs);
  const ids = all.filter(needsSync).map(a => a.aiId);
  const expired = all.filter(a => a.tokenExpired).length;
  const waiting = all.filter(a => !a.tokenExpired && PENDING.includes(a.sync.state));
  if (ids.length)
    return (
      <div className="sy-banner" role="status">
        <b>{L(`${ids.length} 隻 AI 有技能要同步`, `${ids.length} AIs have skills to sync`)}</b>
        <span className="grow" />
        <button type="button" className="btn small primary" data-sy-banner onClick={() => onOpen(ids)}>
          {t(scope ? '同步這個專案' : '全部同步')}
        </button>
      </div>
    );
  if (!waiting.length && !expired) return null;
  // 都通知過：不直接消失，全部裝好才消失；Token 過期的要動手，留「看清單」
  const offline = waiting.some(a => a.sync.state === 'offline');
  return (
    <div className={expired ? 'sy-banner' : 'sy-banner wait'} role="status">
      <span>
        {!!waiting.length && (
          <span className="sy-wait-txt">
            {L(
              `${waiting.length} 隻已通知，${offline ? '等上線' : '同步中'}`,
              `${waiting.length} notified, ${offline ? 'waiting to come online' : 'syncing'}`,
            )}
          </span>
        )}
        {!!waiting.length && !!expired && ' · '}
        {!!expired && (
          <b>
            {L(
              `${expired} 隻 AI 的 Token 已過期，重發後才會同步技能`,
              `${expired} AIs have expired tokens; reissue before syncing skills`,
            )}
          </b>
        )}
      </span>
      {!!expired && (
        <>
          <span className="grow" />
          <button type="button" className="btn small" data-sy-banner onClick={() => onOpen([])}>
            {t('看清單')}
          </button>
        </>
      )}
    </div>
  );
}
