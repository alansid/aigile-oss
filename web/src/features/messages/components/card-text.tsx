// 訊息內文：@提及上色（.mention），並把提到的卡號換成膠囊（舊版 capsuleHtml）
import { Fragment } from 'react';
import { useParticipants, useProjects } from '../../../shared/api/queries';
import { useCardsCache } from '../../../shared/cards';
import { L, t } from '../../../shared/i18n';
import { openFlowQa } from '../../../shared/flow-qa-open';
import { splitMentions } from '../mention-segments';

const ASK_REF = /(?:請開(?:回答頁)?[：:])?\/ask\/(q_\d+)(?![\d])/g;

/** 把「請開：/ask/q_N」切出來，其餘文字照舊 */
function splitAsk(seg: string): (string | { ask: string })[] {
  const out: (string | { ask: string })[] = [];
  let last = 0;
  for (const found of seg.matchAll(ASK_REF)) {
    if (found.index > last) out.push(seg.slice(last, found.index));
    out.push({ ask: found[1]! });
    last = found.index + found[0].length;
  }
  if (last < seg.length || !out.length) out.push(seg.slice(last));
  return out;
}

const CARD_REF = /\b(?:C-\d{3,}|[A-Z]{2,5}-\d+)\b/g;

/** plain：只是藍字連結（收件匣、卡上時間軸，舊版 card-ref-link）；預設是帶狀態的膠囊 */
export function CardText({
  text,
  onOpenCard,
  plain = false,
}: {
  text: string;
  onOpenCard?: (cardId: string) => void;
  plain?: boolean;
}) {
  const people = useParticipants().data ?? [];
  const cards = useCardsCache().data?.byId;
  const projects = useProjects().data?.items;
  const codes = new Set((projects ?? []).map(p => p.code).filter(Boolean));
  // 舊卡號（C-101）對到現行卡號（MAIN-1）：訊息照原樣，顯示與開卡都用現行卡號（舊版 capsuleHtml）
  const byLegacy = new Map<string, string>();
  if (cards) for (const c of Object.values(cards)) if (c.legacyId) byLegacy.set(c.legacyId, c.cardId);
  const out: React.ReactNode[] = [];
  const segments = splitMentions(text, people).flatMap<string | { mention: string } | { ask: string }>(seg =>
    typeof seg === 'string' ? splitAsk(seg) : [seg],
  );
  segments.forEach((seg, si) => {
    if (typeof seg !== 'string' && 'ask' in seg) {
      out.push(
        <a
          key={`q${si}`}
          className="link"
          href={`/ask/${seg.ask}`}
          data-flow-qa={seg.ask}
          onClick={e => {
            e.preventDefault();
            openFlowQa(seg.ask);
          }}
        >
          {L('打開', 'Open')}
        </a>,
      );
      return;
    }
    if (typeof seg !== 'string') {
      out.push(
        <span key={`m${si}`} className="mention">
          {seg.mention}
        </span>,
      );
      return;
    }
    if (!onOpenCard) {
      out.push(<Fragment key={`t${si}`}>{seg}</Fragment>);
      return;
    }
    let last = 0;
    for (const found of seg.matchAll(CARD_REF)) {
      const raw = found[0];
      const id = cards?.[raw] ? raw : (byLegacy.get(raw) ?? raw);
      const card = cards?.[id];
      if (!card && !/^C-/.test(raw) && !codes.has(raw.split('-')[0])) continue;
      out.push(<Fragment key={`t${si}-${last}`}>{seg.slice(last, found.index)}</Fragment>);
      if (plain) {
        out.push(
          <button
            key={`c${si}-${found.index}`}
            type="button"
            className="link card-ref-link"
            data-cap={id}
            onClick={e => {
              e.stopPropagation();
              onOpenCard(id);
            }}
            onKeyDown={e => e.stopPropagation()}
          >
            {id}
          </button>,
        );
        last = found.index + raw.length;
        continue;
      }
      out.push(
        <button
          key={`c${si}-${found.index}`}
          type="button"
          className={card ? 'cap' : 'cap cap-miss'}
          data-cap={id}
          data-st={card?.status}
          title={card ? id : t('點一下查看')}
          onClick={() => onOpenCard(id)}
        >
          {id}
          {card && (
            <>
              <i className="cdot" aria-hidden="true" />
              {t(card.statusName || card.status || '')}
            </>
          )}
        </button>,
      );
      last = found.index + raw.length;
    }
    out.push(<Fragment key={`e${si}`}>{seg.slice(last)}</Fragment>);
  });
  return out;
}
