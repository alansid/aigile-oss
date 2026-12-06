// 訊息內文裡提到的卡號換成膠囊（舊版 capsuleHtml）：看得到的卡帶狀態，認得專案代號但沒載到的點了再查
import { Fragment } from 'react';
import { useProjects } from '../../../shared/api/queries';
import { useCardsCache } from '../../../shared/cards';
import { t } from '../../../shared/i18n';

const CARD_REF = /\b(?:C-\d{3,}|[A-Z]{2,5}-\d+)\b/g;

/** plain：只是藍字連結（收件匣、卡上時間軸，舊版 card-ref-link）；預設是帶狀態的膠囊 */
export function CardText({
  text,
  onOpenCard,
  plain = false,
}: {
  text: string;
  onOpenCard: (cardId: string) => void;
  plain?: boolean;
}) {
  const cards = useCardsCache().data?.byId;
  const projects = useProjects().data?.items;
  const codes = new Set((projects ?? []).map(p => p.code).filter(Boolean));
  const parts: React.ReactNode[] = [];
  let last = 0;
  for (const found of text.matchAll(CARD_REF)) {
    const id = found[0];
    const card = cards?.[id];
    if (!card && !/^C-/.test(id) && !codes.has(id.split('-')[0])) continue;
    parts.push(<Fragment key={last}>{text.slice(last, found.index)}</Fragment>);
    if (plain) {
      parts.push(
        <button
          key={`c${found.index}`}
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
      last = found.index + id.length;
      continue;
    }
    parts.push(
      <button
        key={`c${found.index}`}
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
    last = found.index + id.length;
  }
  parts.push(<Fragment key="end">{text.slice(last)}</Fragment>);
  return parts;
}
