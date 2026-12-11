// 流程等你：代理、問答、提醒多次沒動
import type { Card } from '../../../../shared/cards';
import { L } from '../../../../shared/i18n';
import { flowKey, inView, type FlowTodo, type FlowTodoItem } from '../../../../shared/todo';
import { FlowCondActions } from '../../../card/components/flow-cond-actions';
import { useCardAction, useCardDetail } from '../../../card/queries';

import { Section } from './section';

const what = (x: FlowTodoItem) =>
  x.kind === 'ask'
    ? L(`請你回答 ${x.count || ''} 題`, `${x.count || ''} questions for you`)
    : x.kind === 'restate'
      ? L('請你確認整理的重點', 'Please confirm the points')
      : x.kind === 'draft'
        ? L('等你確認收件整理', 'Waiting for you to confirm the intake draft')
        : L('沒人答或輪數用完，請你決定', 'Please decide: no answer or out of rounds');

export function FlowSection({ flow, cards = [], view, openCard, openQa, meId }: Props) {
  const mine = (x: FlowTodoItem) => inView(x.project, view);
  const delegated = flow.delegated.filter(mine);
  const qa = flow.qa.filter(mine);
  const late = flow.late.filter(mine);
  const count = delegated.length + qa.length + late.length + cards.length;
  if (!count) return null;

  const openButton = (cardId: string) => (
    <button type="button" className="btn small" data-flow-card={cardId} onClick={() => openCard(cardId)}>
      {L('打開卡片', 'Open card')}
    </button>
  );

  return (
    <div data-flow-todo="">
      <Section title={L('流程等你', 'Workflow waiting for you')} count={count}>
        {cards.map(c => {
          const stepId = c.flow?.stepId || '';
          const stepName = c.flow?.stepName || '';
          return (
            <div
              key={`fa:${c.cardId}:${stepId}`}
              className="sugg-row"
              data-flow-item={`f:fa:${c.cardId}:${stepId}`}
            >
              <span className="grow">
                <b>
                  {c.key || c.cardId} {c.title}
                </b>
                {stepName && <span className="muted"> · {stepName}</span>}
              </span>
              {stepId && meId && ['choose', 'approve'].includes(c.flow?.kind || '') && (
                <StepReply cardId={c.cardId} stepId={stepId} meId={meId} />
              )}
              <button
                type="button"
                className="btn small primary"
                data-flow-card={c.cardId}
                data-flow-step={stepId || undefined}
                onClick={() => openCard(c.cardId, stepId || undefined)}
              >
                {L('查看步驟', 'Open step')}
              </button>
            </div>
          );
        })}
        {delegated.map(x => (
          <div key={flowKey(x)} className="sugg-row" data-flow-item={flowKey(x)}>
            <span className="grow">
              <b>{x.title}</b>{' '}
              <span className="flow-delegate-tag">
                {x.owner
                  ? L(`代 ${x.owner}`, `On behalf of ${x.owner}`)
                  : L(`${x.delegate} 代理中`, `${x.delegate} is your delegate`)}
              </span>
              {x.protected && <span className="pill-tag grey">{L('平台保護', 'Platform protection')}</span>}
            </span>
            {openButton(x.cardId!)}
          </div>
        ))}
        {qa.map(x => (
          <div key={flowKey(x)} className="sugg-row" data-flow-item={flowKey(x)}>
            <span className="grow">
              <b>{x.title}</b> · {what(x)}
              {x.askedBy?.name && <span className="muted"> · {x.askedBy.name}</span>}
            </span>
            {x.kind === 'escalated' ? (
              openButton(x.cardId!)
            ) : (
              <button
                type="button"
                className="btn small primary"
                data-flow-qa={x.id}
                onClick={() => openQa(x.id!)}
              >
                {L('打開', 'Open')}
              </button>
            )}
          </div>
        ))}
        {late.map(x => (
          <div key={flowKey(x)} className="sugg-row" data-flow-item={flowKey(x)}>
            <span className="grow flow-late red">
              ⏱ <b>{x.title}</b> · {L('「', '“')}
              {x.name}
              {L('」提醒 3 次還沒動', '” has had 3 reminders')}
            </span>
            {openButton(x.cardId!)}
          </div>
        ))}
      </Section>
    </div>
  );
}
interface Props {
  flow: FlowTodo;
  cards?: Card[];
  meId?: string;
  view: string;
  openCard: (cardId: string, step?: string) => void;
  openQa: (id: string) => void;
}

function StepReply({ cardId, stepId, meId }: { cardId: string; stepId: string; meId: string }) {
  const { data: card } = useCardDetail(cardId);
  const action = useCardAction();
  const step = card?.workflow?.steps?.find(item => item.stepId === stepId);
  if (!card || !step) return null;
  const decision = step.decision;
  const conditions = step.conditions?.filter(
    cond => cond.canDecide && ['approve', 'approval', 'protect'].includes(cond.type),
  );
  return (
    <div className="row wrap">
      {decision?.open &&
        decision.canChoose &&
        decision.options?.map(option => (
          <button
            key={option.id || option.label}
            className="btn small"
            type="button"
            disabled={action.isPending}
            onClick={() =>
              action.mutate({
                cardId,
                path: `steps/${encodeURIComponent(stepId)}/choose`,
                body: { optionId: option.id || option.label },
              })
            }
          >
            {option.label}
          </button>
        ))}
      {conditions?.map(cond => (
        <FlowCondActions key={cond.id} card={card} step={step} cond={cond} meId={meId} />
      ))}
    </div>
  );
}
