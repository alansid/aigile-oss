// 技能同步清單的一列：一隻 AI 在一個專案裡的技能與進度
import { L, t } from '../i18n';
import type { SyncAi } from './skill-sync-model';

const STATE: Record<string, [string, string]> = {
  waiting: ['等叫醒', 'wait'],
  running: ['同步中…', 'run'],
  done: ['✓ 已裝好', 'ok'],
  failed: ['✗ 失敗', 'bad'],
  offline: ['離線（上線後會自動補）', 'off'],
  noreply: ['10 分鐘沒回應', 'bad'],
};
const MARK = {
  latest: ['✓', '最新', 'ok'],
  new: ['●', '有新版', 'new'],
  fix: ['⚠', '要處理', 'fix'],
} as const;

const two = (n: number) => String(n).padStart(2, '0');
/** 今天只寫時分，其他天加月/日 */
function notifiedAt(iso: string) {
  const d = new Date(iso);
  const clock = `${two(d.getHours())}:${two(d.getMinutes())}`;
  return d.toDateString() === new Date().toDateString()
    ? clock
    : `${d.getMonth() + 1}/${d.getDate()} ${clock}`;
}

/** 離線那列寫出什麼時候通知的，看得出是剛通知還是很久以前 */
function offlineText(iso: string) {
  const at = notifiedAt(iso);
  return L(`離線 · 已通知 ${at}，上線後自動裝`, `Offline · notified ${at}, installs when back online`);
}

interface RowProps {
  ai: SyncAi;
  ran: boolean;
  projectName: (id: string) => string;
  onAgain: () => void;
  onReissue: () => void;
}

function Status({ ai, ran, onAgain, onReissue }: RowProps) {
  if (ai.tokenExpired && ai.needs)
    return (
      <span className="sy-st bad">
        {t('Token 已過期，重發後才會同步')}{' '}
        <button type="button" className="btn small danger-outline" onClick={onReissue}>
          {t('重發 Token')}
        </button>
      </span>
    );
  const state = ai.sync.state;
  const known = STATE[state];
  // 「已裝好」只在這次有同步、而且這一段的技能都是最新時才寫
  if (known && (state !== 'done' || (ran && !ai.needs)))
    return (
      <span className={`sy-st ${known[1]}`}>
        {state === 'offline' && ai.sync.requestedAt ? offlineText(ai.sync.requestedAt) : t(known[0])}
        {(state === 'noreply' || state === 'failed') && (
          <>
            {' '}
            <button type="button" className="btn small" onClick={onAgain}>
              {t('再叫一次')}
            </button>
          </>
        )}
      </span>
    );
  const fix = ai.skills.some(s => s.state === 'fix');
  return (
    <span className={`sy-st ${ai.needs ? (fix ? 'fix' : 'new') : 'ok'}`}>
      {t(ai.needs ? (fix ? '⚠ 要處理' : '● 有新版') : '✓ 最新')}
    </span>
  );
}

export function SyncRow(props: RowProps) {
  const { ai, projectName } = props;
  const fix = ai.skills.find(s => s.state === 'fix');
  return (
    <div className="sy-row" data-sy={ai.aiId}>
      <div className="sy-main">
        <b>{ai.name}</b>
        <span className="sy-sk">
          {ai.skills.map(s => (
            <span key={s.skillId} title={s.why && t(s.why)}>
              {s.name} v{s.version}{' '}
              <span className={`sk-mk ${MARK[s.state][2]}`}>
                {MARK[s.state][0]} {t(MARK[s.state][1])}
              </span>
            </span>
          ))}
          {!!ai.removed?.length && (
            <span>
              {L('要移除：', 'To remove: ')}
              {ai.removed.join(L('、', ', '))}
            </span>
          )}
        </span>
        {ai.sync.state === 'failed' && ai.sync.lastLine && (
          <span className="sy-why error">{ai.sync.lastLine}</span>
        )}
        {fix?.why && <span className="sy-why warn-text">⚠ {t(fix.why)}</span>}
        {ai.sync.warn && (
          <span className="sy-why warn-text" data-sy-warn>
            ⚠ {t(ai.sync.warn)}
          </span>
        )}
        {ai.sync.busyIn && (
          <span className="sy-why muted" data-sy-busy>
            {L(
              `正在同步「${projectName(ai.sync.busyIn)}」的技能，好了再同步這一段`,
              `Syncing skills for ${projectName(ai.sync.busyIn)}; sync this part afterwards`,
            )}
          </span>
        )}
      </div>
      <Status {...props} />
    </div>
  );
}
