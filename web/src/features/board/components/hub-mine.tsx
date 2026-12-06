// 首頁「我負責的卡」分頁
import { cardColumn, columnName, type Card } from '../../../shared/cards';
import { L, t } from '../../../shared/i18n';
import { setHubView, useHubView, type Todo } from '../../../shared/todo';
import { ageDays, agoText } from '../format';
import { myCardGroups } from '../hub-logic';
import type { BoardActions } from '../types';

const GROUP_EN: Record<string, string> = {
  最近完成: 'Recently done',
  卡住: 'Blocked',
  等確認: 'In review',
  進行中: 'In progress',
  還沒開始: 'To do',
};

const statusText = (c: Card) =>
  c.statusName && c.statusName !== c.status && cardColumn(c) === c.status
    ? c.statusName
    : t(columnName(cardColumn(c)));

export function HubMyCards({ mine, todo, actions }: Props) {
  const done = useHubView().cards === 'done';
  const { list, groups } = myCardGroups(mine, done, ageDays);
  const row = (c: Card) => (
    <button
      key={c.cardId}
      type="button"
      className="hub-row"
      data-project-card={c.cardId}
      onClick={() => actions.openCard(c.cardId, c.project)}
    >
      <span className="row-title">
        <span className="hub-status" data-status={cardColumn(c)}>
          {statusText(c)}
        </span>{' '}
        <code>{c.cardId}</code> {c.title}
      </span>
      <span className="hub-tag">{todo.projects.name(c.project)}</span>
      <small>{agoText(c.updatedAt)}</small> ›
    </button>
  );
  const options = [
    ['open', L('還沒完成', 'Open')],
    ['done', L('最近完成', 'Recently done')],
  ] as const;
  return (
    <>
      <header className="hub-panel-head">
        <h2>{L('我負責的卡', 'My cards')}</h2>
        <div className="hub-segments">
          {options.map(([value, label]) => (
            <button
              key={value}
              type="button"
              className="btn small"
              data-hub-choice="cards"
              data-value={value}
              aria-pressed={(value === 'done') === done}
              onClick={() => setHubView({ cards: value })}
            >
              {label}
            </button>
          ))}
        </div>
      </header>
      {groups.map(([label, cards]) => (
        <div key={label}>
          <h3>{L(label, GROUP_EN[label] ?? label)}</h3>
          {cards.slice(0, 5).map(row)}
          {cards.length > 5 && (
            <details className="ui-fold">
              <summary>＋ {cards.length - 5}</summary>
              {cards.slice(5).map(row)}
            </details>
          )}
        </div>
      ))}
      {!list.length && (
        <p>
          {done
            ? L('最近 14 天沒有完成的卡。', 'No cards completed in the last 14 days.')
            : L('你目前沒有負責、還沒完成的卡。', 'You have no unfinished cards.')}
        </p>
      )}
    </>
  );
}
interface Props {
  mine: Card[];
  todo: Todo;
  actions: BoardActions;
}
