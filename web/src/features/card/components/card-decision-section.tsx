// 卡片抽屜內的決策區塊（建議方案、結果／暫緩恢復、InlineAnswer 決策動作）
import type { Participant } from '../../../shared/api/types';
import { InlineAnswer, type InlineSubmitPayload } from '../../../shared/inline-answer';
import { t, personName } from '../../../shared/i18n';
import { toast } from '../../../shared/ui/toast';
import { useCardAction, usePostMessage } from '../queries';
import type { CardDetail } from '../types';

export function CardDecisionSection({
  card,
  meId,
  members,
}: {
  card: CardDetail;
  meId: string;
  members: Participant[];
}) {
  const cardAction = useCardAction();
  const postMsg = usePostMessage();
  const decision = card.decision;
  if (card.type !== '決策' || !decision) return null;

  const decidingMe =
    card.status === '待確認' &&
    !decision.result &&
    decision.decider?.participantId === meId &&
    (!card.waitFor || card.waitFor.participantId === meId);

  const canResume =
    decision.deferred &&
    (decision.decider?.participantId === meId || decision.proposer?.participantId === meId);

  async function handleInlineSubmit(payload: InlineSubmitPayload) {
    if (payload.action === 'opinion') {
      const proposerId = decision?.proposer?.participantId;
      await postMsg.mutateAsync({
        requestId: payload.requestId,
        text: `[回覆] ${card.cardId}（決策意見）：${payload.text}`,
        cardId: card.cardId,
        recipientIds: proposerId && proposerId !== meId ? [proposerId] : [],
      });
      toast(t('已送出'));
      return;
    }
    if (payload.action === 'decide' && payload.result) {
      const res = await cardAction.mutateAsync({
        cardId: card.cardId,
        path: 'decide',
        body: { result: payload.result, note: payload.text, version: card.version },
      });
      toast(
        payload.result === '要求補充'
          ? t('已請 {name} 補充', { name: res.waitFor?.name || t('提案人') })
          : t('已記錄決定：{result}', { result: payload.result }),
      );
      return;
    }
    if (payload.action === 'defer') {
      await cardAction.mutateAsync({
        cardId: card.cardId,
        path: 'defer',
        body: { reason: payload.text, version: card.version },
      });
      toast(t('已暫緩，會從「要你處理」移出；要繼續請到「工作」按「恢復」'));
    }
  }

  async function handleResume() {
    await cardAction.mutateAsync({
      cardId: card.cardId,
      path: 'resume',
      body: { version: card.version },
    });
    toast(t('已恢復待決定'));
  }

  return (
    <section className="ddecision" data-testid="card-decision-section">
      <h3>{t('決策')}</h3>
      <p className="dq">{decision.question || card.title}</p>
      <div className="dbox">
        <span className="small muted strong">{t('建議方案')}</span>
        <span>{decision.recommendation || t('未提供')}</span>
      </div>
      <dl className="dfields compact">
        <dt>{t('提案人')}</dt>
        <dd>{personName(decision.proposer?.name || '—')}</dd>
        <dt>{t('決策者')}</dt>
        <dd>{personName(decision.decider?.name || '—')}</dd>
        <dt>{t('影響')}</dt>
        <dd>{decision.impact || '—'}</dd>
        <dt>{t('決定後')}</dt>
        <dd>{decision.afterNext || '—'}</dd>
      </dl>

      {decision.result ? (
        <div className="dresult">
          <b>{t('決定：{0}', { 0: decision.result })}</b>
          <span className="muted small">
            {decision.by?.name || ''}
            {decision.at ? ` · ${decision.at.slice(5, 16).replace('T', ' ')}` : ''}
            {decision.note ? ` · ${decision.note}` : ''}
          </span>
        </div>
      ) : decision.deferred ? (
        <div className="dresult">
          <b>{t('暫緩中')}</b>
          {card.blocker && <span className="muted small">{card.blocker}</span>}
          {canResume && (
            <button
              type="button"
              className="btn small primary"
              disabled={cardAction.isPending}
              data-testid="card-decision-resume"
              onClick={() => void handleResume()}
            >
              {t('恢復')}
            </button>
          )}
        </div>
      ) : decidingMe ? (
        <InlineAnswer
          itemKey={`c:${card.cardId}`}
          kind="decision"
          meId={meId}
          card={card}
          members={members}
          onSubmit={handleInlineSubmit}
        />
      ) : card.status === '待確認' ? (
        <p className="muted small">
          {card.waitFor && card.waitFor.participantId !== decision.decider?.participantId
            ? t('已請 {who} 補充後，再回到 {decider} 決定。', {
                who: card.waitFor.name,
                decider: personName(decision.decider?.name || '') || t('決策者'),
              })
            : t('等 {who} 決定。', { who: card.waitFor?.name || decision.decider?.name || '' })}
        </p>
      ) : null}
    </section>
  );
}
