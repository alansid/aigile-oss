// 工作總覽的清單列。「等確認」分類時每列前面多勾選、後面多「驗收通過」
import { NOTE_TYPE, cardColumn, type Card } from '../../../../shared/cards';
import { L, t } from '../../../../shared/i18n';
import { fmtDate } from '../../format';
import { useWork } from '../../work/context';
import { activityAt, parseYmd } from '../../work/logic';
import { useBoardWrites } from '../../work/writes';
import { CardId, TypeTag, WhoLine } from './card-bits';
import { DoneCheck, useVerifyRules } from './done-bar';
import { archivedTag, cardStatusText, dayTime } from './status-text';

type Open = (cardId: string) => void;

export function CardRow({ card, onOpen }: { card: Card; onOpen: Open }) {
  const work = useWork();
  const me = work.who(card).cls === 'me';
  const classes = ['crow', me && 'me', card.type === NOTE_TYPE && 'note'].filter(Boolean).join(' ');
  const next = card.next ? t(`下一步：${card.next}`) : card.status === '待整理' ? t('尚未整理下一步') : '';
  const sub = [
    next,
    card.claim ? L(`正在做：${card.claim.by?.name || ''}`, `Working on: ${card.claim.by?.name || ''}`) : '',
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <button type="button" className={classes} data-card={card.cardId} onClick={() => onOpen(card.cardId)}>
      <CardId card={card} />
      <span className="crow-main">
        <span className="crow-title">
          <TypeTag card={card} />
          {work.title(card)}
        </span>
        {sub && <span className="muted small">{sub}</span>}
      </span>
      <span className="crow-st">
        <span className="cst" data-st={cardColumn(card)}>
          {cardStatusText(card)}
        </span>
      </span>
      <WhoLine card={card} row />
      <RowTime card={card} />
    </button>
  );
}

/** 有時間篩選時改寫最後有動靜的時間 */
function RowTime({ card }: { card: Card }) {
  const { state } = useWork();
  const { time, dateFrom, dateTo } = state;
  const filtered = !!time && (time !== 'custom' || !!parseYmd(dateFrom) || !!parseYmd(dateTo));
  return (
    <span className="crow-time muted small" title={filtered ? L('最後有動靜', 'Last activity') : undefined}>
      {filtered ? dayTime(activityAt(card)) : fmtDate(card.updatedAt)}
      {card.status === '已封存' && <span className="pill-tag grey">{archivedTag(card)}</span>}
    </span>
  );
}

export function ReviewRow({ card, onOpen }: { card: Card; onOpen: Open }) {
  const { title } = useWork();
  const rules = useVerifyRules();
  const writes = useBoardWrites();
  const can = rules.can(card);
  return (
    <div className="crow-line">
      {can ? (
        <DoneCheck card={card} label={t(`勾選 ${card.cardId} ${title(card)}`)} />
      ) : (
        <span className="sugg-check" />
      )}
      <CardRow card={card} onOpen={onOpen} />
      <span className="crow-act">
        {can ? (
          <button
            type="button"
            className="btn small"
            data-done-ok={card.cardId}
            onClick={() => void writes.verify([card.cardId])}
          >
            {t('驗收通過')}
          </button>
        ) : (
          rules.selfDone(card) && <span className="muted small done-self">{t('你完成的，要別人驗')}</span>
        )}
      </span>
    </div>
  );
}
