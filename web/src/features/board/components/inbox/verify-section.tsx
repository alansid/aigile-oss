// 等你驗收：看回報、驗收通過、退回、批次通過
import { useState } from 'react';
import { flushSync } from 'react-dom';
import { api } from '../../../../shared/api/api';
import { upsertCardInCache, type Card } from '../../../../shared/cards';
import { L, t } from '../../../../shared/i18n';
import { cardTitle, type Todo } from '../../../../shared/todo';
import { confirmDialog } from '../../../../shared/ui/confirm';
import { toast } from '../../../../shared/ui/toast';
import { agoText } from '../../format';
import type { InboxWrites } from '../../inbox-queries';
import type { InboxActions } from '../../inbox-types';
import { useSelection } from '../../use-selection';
import { ReasonModal } from '../reason-modal';
import { BatchBar, RowCheck, Section } from './section';

type VerifyCard = Card & { report?: { messageId: string } | null };

export function VerifySection({ cards, todo, view, writes, actions, onHandled, compact = false }: Props) {
  const selection = useSelection(cards.map(c => c.cardId));
  const [rejecting, setRejecting] = useState<VerifyCard | null>(null);
  const [busy, setBusy] = useState('');
  const [accepting, setAccepting] = useState<{ card: VerifyCard; index: number; fading: boolean } | null>(
    null,
  );
  const title = (c: Card) => cardTitle(c, todo.projects.all);
  const visibleCards = [...cards];
  if (accepting && !cards.some(c => c.cardId === accepting.card.cardId)) {
    visibleCards.splice(accepting.index, 0, accepting.card);
  }

  async function accept(card: VerifyCard, index: number) {
    setBusy(card.cardId);
    setAccepting({ card, index, fading: false });
    if (await writes.patchCard(card, { status: '已完成' }, onHandled)) {
      toast(t(`${card.cardId} 驗收通過`));
      if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        // Commit the fading class before starting its removal timer.
        flushSync(() => setAccepting({ card, index, fading: true }));
        await new Promise<void>(resolve => window.setTimeout(resolve, 250));
      }
    }
    setAccepting(null);
    await writes.refresh();
    setBusy('');
  }
  async function acceptSelected() {
    const ids = selection.selected;
    const ok = await confirmDialog({
      title: t(`把 ${ids.length} 張標為驗收通過？`),
      confirmText: t(`驗收通過 ${ids.length}`),
      message: t(
        `這 ${ids.length} 張會改成「已完成」並記你驗收，跟一張一張按「驗收通過」一樣。要退回的請取消勾選，再一張一張按「退回…」寫原因。`,
      ),
    });
    if (!ok) return;
    const bad: string[] = [];
    // 一張一張送，版本衝突時才不會互相蓋掉
    for (const card of cards.filter(c => ids.includes(c.cardId)))
      if (!(await writes.patchCard(card, { status: '已完成' }))) bad.push(card.cardId);
    selection.clear();
    toast(
      bad.length
        ? t(`${ids.length - bad.length} 張驗收通過，${bad.length} 張沒成功：${bad.join('、')}`)
        : t(`已驗收通過 ${ids.length} 張`),
    );
    await writes.refresh();
  }
  async function reject(card: Card, reason: string, fileIds: string[] | null) {
    const next = await api<Card & { notifyError?: string }>(
      `/api/cards/${encodeURIComponent(card.cardId)}/reject`,
      { method: 'POST', body: { reason, version: card.version, ...(fileIds ? { fileIds } : {}) } },
    );
    onHandled?.();
    upsertCardInCache(writes.client, next);
    const owner = next.owner?.name || 'AI';
    toast(
      next.notifyError
        ? L('卡片已退回，但未能發送回覆：', 'Card returned, but the reply could not be sent: ') +
            next.notifyError
        : L('已退回給 ' + owner, 'Sent back to ' + owner),
    );
    void writes.refresh();
  }

  if (!visibleCards.length) return null;
  return (
    <Section
      className="wverify"
      dot="ok"
      title={t('等你驗收')}
      count={cards.length}
      countClass="ok"
      hint={t('AI 做完交給你的卡：看過沒問題按「驗收通過」，要改按「退回」')}
    >
      <BatchBar
        className="ver-batch"
        label={t('批次驗收通過')}
        allLabel={t('全選等你驗收')}
        all={selection.all}
        onAll={selection.setAll}
        selected={selection.selected.length}
      >
        <button
          type="button"
          className="btn small primary batch-go"
          data-ver-batch=""
          disabled={!!busy || !selection.selected.length}
          onClick={() => void acceptSelected()}
        >
          {t('驗收通過')} {selection.selected.length}
        </button>
      </BatchBar>
      {visibleCards.map((c, index) => (
        <div
          key={c.cardId}
          className={`sugg-row ver-row${accepting?.card.cardId === c.cardId && accepting.fading ? ' fading' : ''}`}
          data-ver-row={c.cardId}
        >
          <RowCheck
            attr="data-ver-check"
            value={c.cardId}
            checked={selection.has(c.cardId)}
            label={t(`勾選 ${c.key || c.cardId} ${title(c)}`)}
            onChange={on => selection.toggle(c.cardId, on)}
          />
          <div className="sugg-main">
            <b>
              <span className="cid">{c.cardId}</span>{' '}
              {!todo.projects.mine.includes(view) && (
                <>
                  <span className="ptag" data-p={c.project}>
                    {todo.projects.name(c.project)}
                  </span>{' '}
                </>
              )}
              <span>{title(c)}</span>
            </b>
            <span className="muted small">
              {c.next && (
                <>
                  {t('下一步：')}
                  <span>{c.next}</span> ·{' '}
                </>
              )}
              <span>
                {agoText(c.updatedAt)}
                {L('交來', ' handed over')}
              </span>
            </span>
          </div>
          <div className="sugg-actions">
            {!compact &&
              (c.report ? (
                <button
                  type="button"
                  className="btn small"
                  data-ver-report={c.report.messageId}
                  onClick={() => actions.goMessages(c.project, c.report?.messageId)}
                >
                  {t('看回報')}
                </button>
              ) : (
                <span className="muted small ver-noreport">{t('AI 還沒交回報')}</span>
              ))}
            <button
              type="button"
              className="btn small"
              data-ver-ok={c.cardId}
              disabled={!!busy}
              onClick={() => void accept(c, index)}
            >
              {t('驗收通過')}
            </button>
            <button
              type="button"
              className="btn small"
              data-ver-no={c.cardId}
              disabled={busy === c.cardId}
              onClick={() => setRejecting(c)}
            >
              {t('退回…')}
            </button>
            {!compact && (
              <button
                type="button"
                className="link small"
                data-card={c.cardId}
                onClick={() => actions.openCard(c.cardId)}
              >
                {t('查看詳情')}
              </button>
            )}
          </div>
        </div>
      ))}
      {rejecting && (
        <ReasonModal
          onClose={() => setRejecting(null)}
          request={{
            title: L(`退回 ${rejecting.cardId}？`, `Send ${rejecting.cardId} back?`),
            label: L(
              '退回原因（必填，會回覆到交接訊息，交過來的 AI 會收到）',
              'Reason (required; sent as a reply to the AI’s handover message)',
            ),
            placeholder: L(
              '哪裡不對、要怎麼改；可以直接貼上截圖',
              'What is wrong and how to fix it; you can paste screenshots',
            ),
            confirm: L('退回', 'Send back'),
            emptyText: L('請寫退回原因', 'Please enter a reason'),
            ids: { input: 'rj-input', error: 'rj-err', button: 'data-rj' },
            attachKey: 'rj:' + rejecting.cardId,
            project: rejecting.project,
            submit: (reason, fileIds) => reject(rejecting, reason, fileIds),
          }}
        />
      )}
    </Section>
  );
}
interface Props {
  cards: VerifyCard[];
  todo: Todo;
  view: string;
  writes: InboxWrites;
  onHandled?: () => void;
  compact?: boolean;
  actions: InboxActions;
}
