// 流程等你：代理、問答、後到的卡、提醒多次沒動
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../../../../shared/api/api';
import { keys } from '../../../../shared/api/keys';
import type { Card } from '../../../../shared/cards';
import { L, t } from '../../../../shared/i18n';
import { flowKey, inView, type FlowTodo, type FlowTodoItem } from '../../../../shared/todo';
import { Modal } from '../../../../shared/ui/modal';
import { toast } from '../../../../shared/ui/toast';

import { Section } from './section';

const what = (x: FlowTodoItem) =>
  x.kind === 'ask'
    ? L(`請你回答 ${x.count || ''} 題`, `${x.count || ''} questions for you`)
    : x.kind === 'restate'
      ? L('請你確認整理的重點', 'Please confirm the points')
      : x.kind === 'draft'
        ? L('請你看收件整理對不對', 'Please check the draft')
        : L('沒人答或輪數用完，請你決定', 'Please decide: no answer or out of rounds');

export function FlowSection({ flow, approvals = [], view, openCard, openQa }: Props) {
  const client = useQueryClient();
  const [picking, setPicking] = useState<FlowTodoItem | null>(null);
  const mine = (x: FlowTodoItem) => inView(x.project, view);
  const delegated = flow.delegated.filter(mine);
  const qa = flow.qa.filter(mine);
  const collections = flow.collections.filter(mine);
  const late = flow.late.filter(mine);
  const count = delegated.length + qa.length + collections.length + late.length + approvals.length;
  if (!count) return null;

  async function decideLate(item: FlowTodoItem, action: 'keep' | 'move', cards?: string[]) {
    try {
      await api(`/api/cards/${encodeURIComponent(item.cardId!)}/collection/late`, {
        method: 'POST',
        body: { action, cards: cards || item.children!.map(x => x.cardId) },
      });
      await client.invalidateQueries({ queryKey: [...keys.team(), 'flow-todo'] });
      return true;
    } catch (err) {
      toast((err as Error).message);
      return false;
    }
  }
  const openButton = (cardId: string) => (
    <button type="button" className="btn small" data-flow-card={cardId} onClick={() => openCard(cardId)}>
      {L('打開卡片', 'Open card')}
    </button>
  );

  return (
    <div data-flow-todo="">
      <Section title={L('流程等你', 'Workflow waiting for you')} count={count}>
        {approvals.map(c => {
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
                {stepName && (
                  <span className="muted">
                    {' '}
                    · {stepName} · {L('等你同意', 'Waiting for your sign-off')}
                  </span>
                )}
              </span>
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
        {collections.map(x => (
          <div key={x.cardId} className="sugg-row collection-todo" data-flow-item={x.cardId}>
            <div className="grow">
              <b>
                {x.cardId} {x.title}
              </b>{' '}
              <span className="collection-tag waiting">{L('後到的卡', 'Cards added later')}</span>
              <p className="small muted">
                {L('已拍版', 'Released')} v{x.version} ·{' '}
                {x.children?.map(c => `${c.cardId} ${c.title}`).join('、')}
              </p>
              <div className="flow-stepbox-acts">
                <button
                  type="button"
                  className="btn small primary"
                  data-collection-action="keep"
                  onClick={() => void decideLate(x, 'keep')}
                >
                  {L('留在這張等下次拍版', 'Keep here until the next release')}
                </button>
                <button
                  type="button"
                  className="btn small"
                  data-collection-action="move"
                  onClick={() => void decideLate(x, 'move')}
                >
                  {L('移到下一張集合卡', 'Move to the next collection')}
                </button>
                <button
                  type="button"
                  className="btn small"
                  data-collection-action="pick"
                  onClick={() => setPicking(x)}
                >
                  {L('一張一張選 ›', 'Choose per card ›')}
                </button>
              </div>
            </div>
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
      {picking && <PickModal item={picking} decide={decideLate} onClose={() => setPicking(null)} />}
    </div>
  );
}
interface Props {
  flow: FlowTodo;
  approvals?: Card[];
  view: string;
  openCard: (cardId: string, step?: string) => void;
  openQa: (id: string) => void;
}

function PickModal({ item, decide, onClose }: PickProps) {
  const [done, setDone] = useState<string[]>([]);
  const rest = (item.children ?? []).filter(c => !done.includes(c.cardId));
  async function pick(cardId: string, action: 'keep' | 'move') {
    if (!(await decide(item, action, [cardId]))) return;
    if (rest.length === 1) onClose();
    setDone(old => [...old, cardId]);
  }
  return (
    <Modal title={t('後到的卡')} onClose={onClose}>
      <div className="stack">
        {rest.map(c => (
          <div key={c.cardId} className="flow-stage-box">
            <b>
              {c.cardId} {c.title}
            </b>
            <div className="flow-stepbox-acts">
              <button
                type="button"
                className="btn small"
                data-collection-pick="keep"
                data-child={c.cardId}
                onClick={() => void pick(c.cardId, 'keep')}
              >
                {L('留下', 'Keep')}
              </button>
              <button
                type="button"
                className="btn small"
                data-collection-pick="move"
                data-child={c.cardId}
                onClick={() => void pick(c.cardId, 'move')}
              >
                {L('移走', 'Move')}
              </button>
            </div>
          </div>
        ))}
      </div>
    </Modal>
  );
}
interface PickProps {
  item: FlowTodoItem;
  decide: (item: FlowTodoItem, action: 'keep' | 'move', cards: string[]) => Promise<boolean>;
  onClose: () => void;
}
