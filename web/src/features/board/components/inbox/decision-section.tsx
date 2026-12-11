// 等你決定：決策卡直接在清單回答
import { inlineAttachments } from '../../../../shared/attachments';
import type { Card } from '../../../../shared/cards';
import { useState } from 'react';
import { L, t, personName } from '../../../../shared/i18n';
import { decisionOptionsOf, recommendedOptionIndex } from '../../../../shared/inline-answer/logic';
import { InlineAnswer } from '../../../../shared/inline-answer';
import { toast } from '../../../../shared/ui/toast';
import type { InboxWrites } from '../../inbox-queries';
import type { InboxActions } from '../../inbox-types';
import { answerDecision } from './answer';

export function DecisionShortActions({
  card,
  meId,
  writes,
  openDetail,
  onHandled,
}: {
  card: Card;
  meId: string;
  writes: InboxWrites;
  openDetail: () => void;
  onHandled: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const options = decisionOptionsOf(card);
  const recommendation = recommendedOptionIndex(card.decision?.recommendation, options);
  async function choose(result: string) {
    setBusy(true);
    try {
      await answerDecision(
        {
          itemKey: `c:${card.cardId}`,
          kind: 'decision',
          action: 'decide',
          text: '',
          result,
          recipients: [],
          requestId: `req_${crypto.randomUUID()}`,
        },
        card,
        meId,
        writes,
        onHandled,
      );
    } catch (error) {
      toast((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {options.map((value, index) => (
        <button
          key={value}
          type="button"
          className={`btn small${recommendation === index ? ' primary' : ''}`}
          disabled={busy}
          onClick={() => void choose(value)}
        >
          {value}
        </button>
      ))}
      <button type="button" className="btn small" onClick={openDetail}>
        {L('看內容', 'View details')}
      </button>
    </>
  );
}

export function DecisionSection({ cards, meId, writes, actions }: Props) {
  if (!cards.length) return null;
  return (
    <section className="wdecisions">
      <div className="wdec-head">
        <h3>{t('等你決定')}</h3>
        <span className="wcount ora">{cards.length}</span>
      </div>
      <div className="dgrid">
        {cards.map(c => (
          <article key={c.cardId} className="dcard" data-dcard={c.cardId}>
            <div className="dcard-top">
              <span className="ctype" data-ty="決策" /* i18n-ok：樣式用的卡片類型 */>
                {t('決策')}
              </span>
              <span className="cid">{c.cardId}</span>
              <span className="grow" />
              <button
                type="button"
                className="link small"
                data-card={c.cardId}
                onClick={() => actions.openCard(c.cardId)}
              >
                {t('詳情 ›')}
              </button>
            </div>
            <h4>{c.decision?.question}</h4>
            <InlineAnswer
              itemKey={`c:${c.cardId}`}
              kind="decision"
              meId={meId}
              card={c}
              attachments={inlineAttachments}
              onSubmit={payload => answerDecision(payload, c, meId, writes)}
            />
            <DecisionBox card={c} />
          </article>
        ))}
      </div>
    </section>
  );
}
interface Props {
  cards: Card[];
  meId: string;
  writes: InboxWrites;
  actions: Pick<InboxActions, 'openCard'>;
}

function DecisionBox({ card }: { card: Card }) {
  const d = card.decision;
  const fields = [
    ['提案人', d?.proposer?.name && personName(d.proposer.name)],
    ['決策者', d?.decider?.name && personName(d.decider.name)],
    ['影響', d?.impact],
    ['決定後', d?.afterNext],
  ] as const;
  return (
    <>
      <div className="dbox">
        <span className="small muted strong">{t('建議方案')}</span>
        <span>{d?.recommendation || t('未提供')}</span>
      </div>
      <dl className="dfields compact">
        {fields.map(([label, value]) => (
          <div key={label} style={{ display: 'contents' }}>
            <dt>{t(label)}</dt>
            <dd>{value || '—'}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}
