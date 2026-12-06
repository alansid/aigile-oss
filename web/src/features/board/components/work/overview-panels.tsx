// 工作總覽上面三塊：要你處理、卡住、最近完成（各列前 3 張）
import { DAY_MS } from '../../work/logic';
import { NOTE_TYPE, cardColumn, isClosedStatus, type Card } from '../../../../shared/cards';
import { L, t } from '../../../../shared/i18n';
import { decidingMe } from '../../../../shared/todo';
import { fmtDate } from '../../format';
import { statusName, useWork } from '../../work/context';
import { hiddenIn } from '../../work/logic';
import { cardStatusText, waitText } from './status-text';

const ARCHIVE_DAYS = 7;

interface PanelProps {
  title: string;
  tone: 'mine' | 'blocked' | 'done';
  list: Card[];
  total?: number;
  empty: string;
  meta: (c: Card) => string;
  /** 「查看全部」要切到哪個分類 */
  target: string;
  onOpen: (cardId: string) => void;
  onFilter: (filter: string) => void;
  extra?: React.ReactNode;
}

function Panel(props: PanelProps) {
  const { title, tone, list, empty, meta, target, onOpen, onFilter, extra } = props;
  const work = useWork();
  return (
    <section className={list.length ? `wpanel ${tone} has` : `wpanel ${tone}`}>
      <div className="wpanel-head">
        <span className="wdot" />
        <b>{title}</b>
        <span className="wcount">{props.total ?? list.length}</span>
      </div>
      {list.slice(0, 3).map(c => (
        <button
          key={c.cardId}
          type="button"
          className="wpanel-item"
          data-card={c.cardId}
          onClick={() => onOpen(c.cardId)}
        >
          <span>{work.title(c)}</span>
          <span className="muted small">{meta(c)}</span>
        </button>
      ))}
      {!list.length && <p className="muted small">{empty}</p>}
      {list.length > 3 && (
        <button type="button" className="link small" data-filter={target} onClick={() => onFilter(target)}>
          {t(`查看全部 ${list.length} 張`)}
        </button>
      )}
      {extra}
    </section>
  );
}

interface Props {
  cards: Card[];
  onOpen: (cardId: string) => void;
  onFilter: (filter: string) => void;
}

export function OverviewPanels({ cards, onOpen, onFilter }: Props) {
  const { me, cache, project, state } = useWork();
  const hidden = (column: string) => hiddenIn(cache, project, column, state);
  const mine = cards.filter(
    c =>
      c.type !== NOTE_TYPE &&
      c.waitFor?.participantId === me.participantId &&
      !isClosedStatus(c.status) &&
      !decidingMe(c, me.participantId),
  );
  const blocked = cards.filter(c => c.status === '受阻');
  const done = cards.filter(c => cardColumn(c) === '已完成');
  const archived = cache.archived.count;
  const doneMeta = (c: Card) => {
    const at = new Date(c.verified?.at || c.done?.at || c.updatedAt).getTime();
    const closing = (c.verified || c.flow) && at + ARCHIVE_DAYS * DAY_MS - Date.now() < DAY_MS;
    return [closing ? t('明天收起') : '', c.done?.by?.name || '', fmtDate(c.done?.at || c.updatedAt)]
      .filter(Boolean)
      .join(' · ');
  };
  const shared = { onOpen, onFilter };
  return (
    <div className="wpanels">
      <Panel
        {...shared}
        title={t('要你處理')}
        tone="mine"
        list={mine}
        target="open"
        empty={t('目前沒有要你處理的卡片。')}
        meta={c => `${cardStatusText(c)} · ${c.owner?.name || t('未指派')}`}
      />
      <Panel
        {...shared}
        title={statusName('受阻')}
        tone="blocked"
        list={blocked}
        total={blocked.length + hidden('受阻')}
        target="受阻" // i18n-ok：狀態值
        empty={L('沒有卡住的卡片。', 'No blocked cards.')}
        meta={c => waitText(c, me.participantId) || L('沒寫原因', 'No reason given')}
      />
      <Panel
        {...shared}
        title={t('最近完成（7 天）')}
        tone="done"
        list={done}
        total={done.length + hidden('已完成')}
        target="已完成" // i18n-ok：狀態值
        empty={cache.doneSkipped ? t('因為上限沒有載入已完成的卡') : t('最近 7 天沒有完成的卡片。')}
        meta={doneMeta}
        extra={
          archived > 0 && (
            <button
              type="button"
              className="link small"
              data-filter="已封存" // i18n-ok：篩選值
              onClick={() => onFilter('已封存')}
            >
              {t(`更早的 ${archived} 張已封存`)}
            </button>
          )
        }
      />
    </div>
  );
}
