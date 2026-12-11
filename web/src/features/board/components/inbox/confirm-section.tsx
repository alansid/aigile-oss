// [需確認] 訊息：直接回、標為已處理、批次已處理
import type { Me } from '../../../../shared/api/types';
import { L, t } from '../../../../shared/i18n';
import { markAnswered, type TeamDecision } from '../../../../shared/todo';
import { confirmDialog } from '../../../../shared/ui/confirm';
import { toast } from '../../../../shared/ui/toast';
import { agoText } from '../../format';
import type { InboxWrites } from '../../inbox-queries';
import type { InboxActions } from '../../inbox-types';
import { useSelection } from '../../use-selection';
import { ConfirmReply } from './confirm-reply';
import { BatchBar, RowCheck, Section } from './section';

export function ConfirmSection({ items, texts, me, writes, actions }: Props) {
  const selection = useSelection(items.map(d => d.messageId));
  if (!items.length) return null;

  async function resolve(id: string) {
    const r = await writes.resolveConfirms([id]);
    if (r.failed) return toast(r.message);
    markAnswered(r.done);
    toast(t('已從「要你處理」移出'));
    await writes.refresh();
  }
  async function resolveSelected() {
    const ids = selection.selected;
    const ok = await confirmDialog({
      title: L(`把 ${ids.length} 則 [需確認] 標為已處理？`, `Mark ${ids.length} [需確認] posts as handled?`),
      confirmText: t('標為已處理'),
      message: L(
        '這幾則會從「所有人」的「要你處理」移走，不會回覆提問的 AI，也不會叫醒它。AI 下次讀到時會看到「已處理（未回覆）」，當成暫緩，不再等、不重問；之後要做請你再主動提。',
        "They leave EVERYONE's To-do list. The AI that asked gets no reply and is not woken. Next time it reads, it sees “handled (no reply)”, treats it as postponed and will not ask again; bring it up yourself if you want it later.",
      ),
    });
    if (!ok) return;
    const r = await writes.resolveConfirms(ids);
    markAnswered(r.done);
    selection.clear();
    toast(
      r.failed
        ? L(
            `${r.done.length} 則已處理，${r.failed} 則失敗：${r.message}`,
            `${r.done.length} handled, ${r.failed} failed: ${r.message}`,
          )
        : L(`已把 ${ids.length} 則標為已處理`, `Marked ${ids.length} as handled`),
    );
    await writes.refresh();
  }

  return (
    <Section
      title={L('[需確認] 訊息', '[需確認] messages')}
      count={items.length}
      countClass="ora"
      hint={t('等你回答的問題，可以直接在這裡選；要看前後文按「到訊息處理」')}
    >
      <BatchBar
        className="conf-batch"
        label={t('批次標為已處理')}
        allLabel={L('全選 [需確認] 訊息', 'Select all [需確認] posts')}
        all={selection.all}
        onAll={selection.setAll}
        selected={selection.selected.length}
      >
        <button
          type="button"
          className="btn small batch-go"
          data-conf-done=""
          disabled={!selection.selected.length}
          onClick={() => void resolveSelected()}
        >
          {L(`標為已處理（${selection.selected.length}）`, `Mark handled (${selection.selected.length})`)}
        </button>
      </BatchBar>
      {items.map(d => (
        <div key={d.messageId} className="sugg-row conf-row" data-conf-row={d.messageId}>
          <RowCheck
            attr="data-conf-check"
            value={d.messageId}
            checked={selection.has(d.messageId)}
            label={L(`勾選「${d.title || '（無標題）'}」`, `Select "${d.title || '(untitled)'}"`)}
            onChange={on => selection.toggle(d.messageId, on)}
          />
          <div className="sugg-main">
            <b>{d.title || t('（無標題）')}</b>
            <span className="muted small">
              {d.author?.name} · {agoText(d.createdAt)}
              {!!d.replyCount && L(` · 後續回覆 ${d.replyCount} 則`, ` · ${d.replyCount} follow-up replies`)}
            </span>
          </div>
          <div className="sugg-actions">
            <button
              type="button"
              className="btn small"
              data-todo-jump={d.messageId}
              onClick={() => actions.goMessages(d.project)}
            >
              {t('到訊息處理')}
            </button>
            <button
              type="button"
              className="btn small"
              data-todo-resolve={d.messageId}
              title={t('已經決定了，從這裡移出')}
              onClick={() => void resolve(d.messageId)}
            >
              {t('已處理')}
            </button>
          </div>
          {texts.has(d.messageId) && (
            <details className="conf-text">
              <summary>{L('看原文', 'View original')}</summary>
              <div>{texts.get(d.messageId)!.replace(/^\s*\[需確認\]\s*/, '')}</div>
            </details>
          )}
          <ConfirmReply messageId={d.messageId} me={me} writes={writes} />
        </div>
      ))}
    </Section>
  );
}
interface Props {
  items: TeamDecision[];
  texts: ReadonlyMap<string, string>;
  me: Me;
  writes: InboxWrites;
  actions: InboxActions;
}
