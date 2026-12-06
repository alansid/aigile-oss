// AI 建議：採用、略過、留言、批次（不提供一鍵全部採用）
import { api } from '../../../../shared/api/api';
import type { Suggestion } from '../../../../shared/cards';
import { L, t } from '../../../../shared/i18n';
import { InlineAnswer } from '../../../../shared/inline-answer';
import { confirmDialog } from '../../../../shared/ui/confirm';
import { toast } from '../../../../shared/ui/toast';
import type { InboxWrites } from '../../inbox-queries';
import type { InboxActions } from '../../inbox-types';
import { useSelection } from '../../use-selection';
import { answerSuggestion } from './answer';
import { RowCheck } from './section';

const what = (g: Suggestion) =>
  g.kind === 'create'
    ? t(
        `建立${g.create?.type ?? ''}卡片「${g.create?.title ?? ''}」，負責人 ${g.create?.owner?.name || t('未指派')}`,
      )
    : L(
        `${g.card?.cardId ?? ''} ${g.card?.title ?? ''} 狀態改為「${g.to ?? ''}」`,
        `${g.card?.cardId ?? ''} ${g.card?.title ?? ''} status changed to "${t(g.to ?? '')}"`,
      ) + (g.waitFor ? t(`，等 ${g.waitFor.name}`) : '');

export function SuggestionSection({ items, meId, writes, actions, batch: batched = true }: Props) {
  const selection = useSelection(items.map(g => g.suggestionId));
  if (!items.length) return null;

  async function runBatch(action: 'apply' | 'skip') {
    const ids = selection.selected;
    const apply = action === 'apply';
    const ok = await confirmDialog({
      title: apply ? t('批次採用') : t('批次略過'),
      message: apply
        ? t(
            `確定採用已勾選的 ${ids.length} 則 AI 建議？卡片會依建議建立或更新，提案的 AI 會收到一則合併通知。採用後不能整批還原，要改請到卡片上改。`,
          )
        : t(`確定略過已勾選的 ${ids.length} 則 AI 建議？卡片不會改變；略過後這幾則不能再採用。`),
      confirmText: apply ? t('採用') : t('略過'),
    });
    if (!ok) return;
    try {
      const r = await api<{ done: number; failed: number; results: { error?: string }[] }>(
        '/api/suggestions/batch',
        { method: 'POST', body: { ids, action } },
      );
      selection.clear();
      const expired = r.results.filter(x => x.error === 'EXPIRED').length;
      const head = apply
        ? L(`已採用 ${r.done} 則`, `Applied ${r.done}`)
        : L(`已略過 ${r.done} 則`, `Skipped ${r.done}`);
      const parts = [head];
      if (expired)
        parts.push(
          L(
            `${expired} 則已過期（卡片有變動）被跳過，請改為略過`,
            `${expired} expired (the card changed) and were skipped; please skip them instead`,
          ),
        );
      const other = r.failed - expired;
      if (other > 0)
        parts.push(L(`${other} 則失敗（可能已被處理）`, `${other} failed (may already be handled)`));
      toast(parts.join(L('，', ', ')));
    } catch (err) {
      toast((err as Error).message);
    }
    await writes.refresh();
  }

  return (
    <section className="wsugg">
      <div className="wsugg-head">
        <span className="wdot sg" />
        <h3>{t('AI 建議')}</h3>
        <span className="wcount pur">{items.length}</span>
        <span className="muted small">{t('由你採用後才會建立或更新卡片')}</span>
      </div>
      {batched && (
        <div className="batch-bar" role="group" aria-label={t('批次處理')}>
          <span className="small">
            {L('已選', 'Selected')} <b>{selection.selected.length}</b>
          </span>
          <button
            type="button"
            className="btn small primary"
            data-batch="apply"
            disabled={!selection.selected.length}
            onClick={() => void runBatch('apply')}
          >
            {t('批次採用')}
          </button>
          <button
            type="button"
            className="btn small"
            data-batch="skip"
            disabled={!selection.selected.length}
            onClick={() => void runBatch('skip')}
          >
            {t('批次略過')}
          </button>
          <span className="muted small">{t('逐則勾選後才能批次處理，不提供一鍵全部採用')}</span>
        </div>
      )}
      {items.map(g => (
        <div
          key={g.suggestionId}
          className={g.expired ? 'sugg-row expired' : 'sugg-row'}
          data-sugg-row={g.suggestionId}
        >
          {batched && (
            <RowCheck
              attr="data-sugg-check"
              value={g.suggestionId}
              checked={selection.has(g.suggestionId)}
              label={t('勾選這則建議')}
              onChange={on => selection.toggle(g.suggestionId, on)}
            />
          )}
          <Main suggestion={g} onBasis={() => actions.goMessages(g.project)} />
          <div className="sugg-actions">
            {!g.expired && (
              <button
                type="button"
                className="btn small primary"
                data-sugg-apply={g.suggestionId}
                onClick={() => void writes.suggestion(g.suggestionId, 'apply')}
              >
                {t('採用')}
              </button>
            )}
            {g.kind === 'create' && (
              <button
                type="button"
                className="btn small"
                data-sugg-edit={g.suggestionId}
                onClick={() => actions.editSuggestion(g)}
              >
                {t('編輯後採用')}
              </button>
            )}
            <button
              type="button"
              className="btn small"
              data-sugg-skip={g.suggestionId}
              onClick={() => void writes.suggestion(g.suggestionId, 'skip')}
            >
              {t('略過')}
            </button>
          </div>
          <InlineAnswer
            itemKey={`s:${g.suggestionId}`}
            kind="sugg"
            meId={meId}
            suggestion={g}
            onSubmit={payload => answerSuggestion(payload, g, meId, writes)}
          />
        </div>
      ))}
    </section>
  );
}
interface Props {
  items: Suggestion[];
  meId: string;
  writes: InboxWrites;
  actions: Pick<InboxActions, 'goMessages' | 'editSuggestion'>;
  /** 工作總覽不提供勾選與批次 */
  batch?: boolean;
}

function Main({ suggestion: g, onBasis }: { suggestion: Suggestion; onBasis: () => void }) {
  return (
    <div className="sugg-main">
      <div className="sugg-top">
        <span className="sgk">{g.kind === 'create' ? t('建立卡片') : t('更新狀態')}</span>
        {g.expired && (
          <span className="cmark stale" title={t('這張卡在建議之後已有變動，只能略過')}>
            {t('已過期')}
          </span>
        )}
        <span className="muted small">{g.from?.name}</span>
      </div>
      <b>{what(g)}</b>
      <span className="small">{g.why}</span>
      {g.basisMessageId && (
        <button type="button" className="link small" data-sugg-basis={g.basisMessageId} onClick={onBasis}>
          {t('看依據訊息')}
        </button>
      )}
    </div>
  );
}
