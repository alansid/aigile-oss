// 警告用小標籤，不搶右邊那顆按鈕
import { L } from '../../../shared/i18n';
import { needsToken, runtimeOf, tokenLevel } from '../ai-state';
import { when } from '../when';
import type { MyAiItem, Row } from '../types';

export function AiTags({ ai, row, now, onAct }: Props) {
  if (ai.status !== 'active') return null;
  const token = !ai.cloud && needsToken(ai, now) && tokenLevel(ai.expiresAt, now) !== 'expired';
  const runtime = runtimeOf(ai) as { transportMode?: string; unackedAttention?: number } | null;
  const tag = (cls: string, act: string, text: string) => (
    <button type="button" className={`pill-tag ${cls} ma-tag`} data-act={act} onClick={() => onAct(act)}>
      {text}
    </button>
  );
  return (
    <>
      {token &&
        tag(
          'yellow',
          'reissue',
          L(`Token ${when(ai.expiresAt!)} 到期`, `Token expires ${when(ai.expiresAt!)}`) +
            (row.btn?.[0] === 'reissue' ? '' : L(' · 重發', ' · reissue')),
        )}
      {!!ai.skillsWaiting &&
        tag(
          'yellow ma-skw',
          'skills',
          L(`技能 ${ai.skillsWaiting} 等你允許`, `${ai.skillsWaiting} skills need your OK`),
        )}
      {!!ai.waitingYou &&
        tag('blue', 'inbox', L(`等你回 ${ai.waitingYou} 則`, `Waiting for your reply (${ai.waitingYou})`))}
      {runtime?.transportMode === 'polling' && (
        <span className="muted small">{L('輪詢模式', 'Polling')}</span>
      )}
      {!!ai.pendingCount && (
        <span className="muted small">{L(`待處理 ${ai.pendingCount} 則`, `${ai.pendingCount} pending`)}</span>
      )}
      {!!runtime?.unackedAttention && (
        <span className="warn-text small">
          {L(`未確認 ${runtime.unackedAttention} 則`, `${runtime.unackedAttention} unacknowledged`)}
        </span>
      )}
    </>
  );
}
interface Props {
  ai: MyAiItem;
  row: Row;
  now: number;
  onAct: (act: string) => void;
}
