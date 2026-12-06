// 首頁「要你處理」分頁：只列不決定，點一項進那個專案處理
import { L, t } from '../../../shared/i18n';
import { setHubView, useHubView, type Todo, type TodoItem } from '../../../shared/todo';
import { agoText } from '../format';
import { needGroups, type NeedRow } from '../hub-logic';
import type { BoardActions } from '../types';

const GROUP_EN: Record<string, string> = {
  要你決定: 'Decide',
  要你回覆: 'Reply',
  等你驗收: 'Accept',
  其他: 'Other',
};
const GROUP_CLASS: Record<string, string> = { 要你決定: 'decide', 要你回覆: 'reply', 等你驗收: 'verify' };

export function HubNeeds({ todo, actions }: { todo: Todo; actions: BoardActions }) {
  const { group } = useHubView();
  const name = (p: string | null) => (p ? todo.projects.name(p) : L('跨專案頻道', 'Cross-project channel'));
  const groups = needGroups(todo.items, group, name);
  const options = [
    ['type', L('照類別', 'By type')],
    ['project', L('照專案', 'By project')],
  ] as const;
  return (
    <>
      <header className="hub-panel-head">
        <h2>{L('要你處理', 'Needs you')}</h2>
        <div className="hub-segments">
          {options.map(([value, label]) => (
            <button
              key={value}
              type="button"
              className="btn small"
              data-hub-choice="group"
              data-value={value}
              aria-pressed={group === value}
              onClick={() => setHubView({ group: value })}
            >
              {label}
            </button>
          ))}
        </div>
      </header>
      {groups.map(g => (
        <div key={g.label}>
          <div className={`group-title ${group === 'type' ? (GROUP_CLASS[g.label] ?? '') : ''}`}>
            <h3>{group === 'type' ? L(g.label, GROUP_EN[g.label] ?? g.label) : g.label}</h3>
            <small>{g.count}</small>
          </div>
          {g.rows.map(row => (
            <Row
              key={Array.isArray(row) ? 'batch:' + row[0]!.p : row.key}
              row={row}
              todo={todo}
              actions={actions}
            />
          ))}
        </div>
      ))}
      {!groups.length && <Empty />}
    </>
  );
}

function Empty() {
  return (
    <div className="hub-empty">
      <strong>✓</strong>
      <h3>{L('目前沒有要你處理的事。', 'Nothing needs you right now.')}</h3>
      <p>
        {L('有新的決定、回覆或驗收時會出現在這裡。', 'New decisions, replies and reviews will appear here.')}
      </p>
      <button
        type="button"
        className="btn small"
        data-hub-choice="tab"
        data-value="mine"
        aria-pressed="false"
        onClick={() => setHubView({ tab: 'mine' })}
      >
        {L('看我負責的卡', 'View my cards')}
      </button>
    </div>
  );
}

/** 一項的時間：卡片看更新時間，通知看建立時間，[需確認] 看團隊狀態 */
function stamp(item: TodoItem, todo: Todo) {
  const [kind, id, cardId] = item.key.split(':') as [string, string, string?];
  if (kind === 'f' && id === 'fa' && cardId) {
    return todo.input.cards.find(c => c.cardId === cardId)?.updatedAt;
  }
  if (kind === 'c' || kind === 'v') return todo.input.cards.find(c => c.cardId === id)?.updatedAt;
  return (
    todo.input.notices.find(n => n.notificationId === id)?.createdAt ??
    todo.input.team?.decisions.find(d => d.messageId === (item.mid || id))?.createdAt
  );
}

function open(item: TodoItem, todo: Todo, actions: BoardActions) {
  if (item.kind === '私訊') {
    const notice = todo.input.notices.find(n => n.notificationId === item.key.slice(2));
    if (notice) return actions.goDm(notice.sender.participantId, notice.project);
  }
  if (item.key[0] === 'j') return actions.joinReview(item.p ?? '');
  if (item.key[0] === 'k') return actions.skills(item.p ?? '');
  actions.goInbox(item.p || 'cross', item.key);
  if (item.key[0] === 'c' && !item.p) actions.openCard(item.key.slice(2));
}

function actionLabel(item: TodoItem, batch: boolean) {
  if (batch) return L('去驗收', 'Verify');
  if (item.kind === '需確認' || item.kind === '決策') return L('去決定', 'Decide');
  return item.kind === '回覆' ? L('回覆', 'Reply') : L('查看', 'Open');
}

function Row({ row, todo, actions }: { row: NeedRow; todo: Todo; actions: BoardActions }) {
  const batch = Array.isArray(row) ? row : null;
  const item = Array.isArray(row) ? row[0]! : row;
  const project = item.p || 'cross';
  const decide = item.kind === '需確認' || item.kind === '決策';
  const card = batch ? undefined : todo.input.cards.find(c => c.cardId === item.key.slice(2));
  const at = batch
    ? batch
        .map(x => stamp(x, todo))
        .filter(Boolean)
        .sort()[0]
    : stamp(item, todo);
  return (
    <button
      type="button"
      className="ht-row hub-row"
      data-accept-project={batch ? project : undefined}
      data-hub-todo={batch ? undefined : item.key}
      data-hub-proj={batch ? undefined : project}
      onClick={() => (batch ? actions.goInbox(project, undefined, true) : open(item, todo, actions))}
    >
      <span className="row-title">
        {card && (
          <>
            <code>{card.cardId}</code>{' '}
          </>
        )}
        {batch ? `${batch.length} ${L('張做完等你驗收', 'done cards to accept')}` : item.title}
      </span>
      <span className="hub-tag">{project === 'cross' ? t('跨專案頻道') : todo.projects.name(project)}</span>
      <small>
        {batch ? L('最早', 'Oldest') + ' ' : ''}
        {at ? agoText(at) : ''}
      </small>
      <b className={decide ? 'row-action primary' : 'row-action'}>{actionLabel(item, !!batch)}</b>
    </button>
  );
}
