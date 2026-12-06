// 看板卡與清單列共用的小塊：卡號、類型、母子卡、等誰
import { NOTE_TYPE, type Card } from '../../../../shared/cards';
import { L } from '../../../../shared/i18n';
import { Avatar } from '../../../../shared/ui/avatar';
import { useWork } from '../../work/context';

export function CardId({ card }: { card: Card }) {
  return (
    <span className="cid">
      {card.type === NOTE_TYPE && (
        <>
          <span aria-label={L('人的紀錄', 'Human note')}>
            <svg
              className="ui-ico"
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
              focusable="false"
            >
              <rect x="5" y="11" width="14" height="9" rx="2" />
              <path d="M8 11V8a4 4 0 0 1 8 0v3" />
            </svg>
          </span>{' '}
        </>
      )}
      {card.cardId}
    </span>
  );
}

export const TypeTag = ({ card }: { card: Card }) =>
  card.type === '決策' ? (
    <span className="ctype" data-ty="決策" /* i18n-ok：樣式用的卡片類型 */>
      {L('決策', 'Decision')}
    </span>
  ) : null;

export function FamilyBadge({ card }: { card: Card }) {
  return (
    <>
      {card.parent && (
        <span className="family-badge is-child" title={`${card.parent.cardId} ${card.parent.title ?? ''}`}>
          ↑ {card.parent.cardId}
        </span>
      )}
      {!!card.childCount && (
        <span className="family-badge">
          {L('子卡', 'Sub-cards')} {card.doneChildCount}/{card.childCount}
        </span>
      )}
    </>
  );
}

export function WhoLine({ card, row = false }: { card: Card; row?: boolean }) {
  const { who, person } = useWork();
  const w = who(card);
  const kind = row ? ' crow-wait small' : w.cls === 'me' || w.cls === 'bad' ? ' cwait' : '';
  return (
    <span
      className={`cwho${kind}${w.cls ? ' ' + w.cls : ''}${card.flow ? ' fl' : ''}`}
      title={w.title || w.text}
    >
      {w.p && <Avatar of={person(w.p)} />}
      <span>{w.text}</span>
    </span>
  );
}

type Collection = NonNullable<NonNullable<Card['flow']>['collection']>;
export function CollectionProgress({ value: { count, limit, expectedAt } }: { value: Collection }) {
  const cards = limit ? `${count}／${limit}` : String(count);
  const time = expectedAt
    ? new Intl.DateTimeFormat(L('zh-TW', 'en'), {
        timeZone: 'Asia/Taipei',
        month: 'numeric',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }).format(new Date(expectedAt))
    : '';
  return (
    <>
      <b>{L(`已收 ${cards} 張`, `${cards} cards collected`)}</b>
      {time && (
        <>
          {' '}
          <time className="muted" dateTime={expectedAt!}>
            {L('預計開始', 'Expected start')} {time}
          </time>
        </>
      )}
    </>
  );
}
