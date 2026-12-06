// 私訊清單（舊版 dmListHtml）
import type { Participant } from '../../../shared/api/types';
import { t } from '../../../shared/i18n';
import { dmGist } from '../../../shared/todo';
import { Avatar } from '../../../shared/ui/avatar';
import { dupNames, splitDmList } from '../dm-logic';
import { openDmPanel, toggleDmMore } from '../dm-store';
import type { DmSummaryItem } from '../types';

/** 伺服器寫的固定字要翻；使用者打的字不翻 */
const FIXED =
  /^(?:🧩|🖼) |^(?:有角色提案|角色提案（已處理）|有頭像提案|頭像提案（已處理）)$/u; /* i18n-ok：比對原文 */

function preview(sum: DmSummaryItem | undefined) {
  if (!sum) return t('還沒有私訊');
  const gist = dmGist(sum.text, !!sum.fromSystem, t);
  const text = FIXED.test(gist) ? t(gist) : gist;
  if (sum.fromSystem) return t('平台通知：') + text;
  return (sum.fromMe ? t('你：') : '') + text;
}

interface Props {
  ais: Participant[];
  summaries: ReadonlyMap<string, DmSummaryItem>;
  unread: ReadonlyMap<string, number>;
  more: boolean;
}

export function DmList({ ais, summaries, unread, more }: Props) {
  const { top, rest } = splitDmList(ais, summaries, unread);
  const dups = dupNames(ais);
  const row = (a: Participant) => {
    const n = unread.get(a.participantId) ?? 0;
    return (
      <button
        key={a.participantId}
        type="button"
        className="dm-row"
        data-dm-open={a.participantId}
        onClick={() => openDmPanel(a.participantId)}
      >
        <Avatar of={a} />
        <span className="dm-row-main">
          <b>
            {a.name}
            {a.shortCode && dups.has(a.name.trim().toLowerCase()) && (
              <span className="name-code">{a.shortCode}</span>
            )}
          </b>
          <span className="dm-prev">{preview(summaries.get(a.participantId))}</span>
        </span>
        {!!n && (
          <span className="dm-unread" aria-label={t(`${n} 則未讀`)}>
            {n}
          </span>
        )}
      </button>
    );
  };
  return (
    <div className="dm-listpage">
      <p className="muted small dm-lp-note">{t('只有你和自己的 AI 看得到。')}</p>
      {top.map(row)}
      {rest.length > 0 && (
        <>
          <button
            type="button"
            className="dm-row dm-more"
            data-dm-more
            aria-expanded={more}
            onClick={toggleDmMore}
          >
            {more ? t('－ 收起') : t(`＋ 私訊其他 AI（${rest.length}）`)}
          </button>
          {more && rest.map(row)}
        </>
      )}
    </div>
  );
}
