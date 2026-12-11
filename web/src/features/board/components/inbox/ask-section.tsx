// 要你回覆：看預覽、不用回、批次不用回、流程／雲端 AI 的快捷鈕
import { useLayoutEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../../../shared/api/api';
import { keys } from '../../../../shared/api/keys';
import type { Me } from '../../../../shared/api/types';
import { L, t } from '../../../../shared/i18n';
import { cardRefsIn, type Notice, type Todo } from '../../../../shared/todo';
import { confirmDialog } from '../../../../shared/ui/confirm';
import { toast } from '../../../../shared/ui/toast';
import { CardText } from '../../../messages/components/card-text';
import { agoText } from '../../format';
import { askShown } from '../../inbox-logic';
import type { InboxWrites } from '../../inbox-queries';
import type { InboxActions } from '../../inbox-types';
import { useSelection } from '../../use-selection';
import { ConfirmReply } from './confirm-reply';
import { BatchBar, RowCheck, Section } from './section';

export function AskSection({ items, todo, writes, actions, me }: Props) {
  const selection = useSelection(items.map(n => n.notificationId));
  if (!items.length) return null;

  async function skipSelected() {
    const ids = selection.selected;
    const ok = await confirmDialog({
      title: L(`這 ${ids.length} 則都不用回？`, `No reply needed for these ${ids.length}?`),
      confirmText: t('不用回'),
      message: L(
        '只會從你的「要你回覆」清單移走，不會回覆提問的人，也不會叫醒任何 AI。還在等你回覆的 AI 會繼續等；要回答請到訊息裡回覆。別人的清單不受影響。',
        'They only leave your "Needs your reply" list. Nobody gets a reply and no AI is woken. An AI still waiting for you keeps waiting; to answer, reply in Messages. Other people\'s lists are not affected.',
      ),
    });
    if (!ok) return;
    selection.clear();
    await writes.ackNotes(
      ids,
      L(`已把 ${ids.length} 則標為不用回`, `Marked ${ids.length} as no reply needed`),
    );
  }

  return (
    <Section
      title={t('要你回覆')}
      count={items.length}
      countClass="ora"
      hint={t('別人指定要你回覆的訊息；回覆了或按「不用回」就移走')}
    >
      <BatchBar
        className="ask-batch"
        label={t('批次不用回')}
        allLabel={t('全選要你回覆')}
        all={selection.all}
        onAll={selection.setAll}
        selected={selection.selected.length}
      >
        <button
          type="button"
          className="btn small batch-go"
          data-ask-done=""
          disabled={!selection.selected.length}
          onClick={() => void skipSelected()}
        >
          {L(`不用回（${selection.selected.length}）`, `Not needed (${selection.selected.length})`)}
        </button>
      </BatchBar>
      {items.map(n => (
        <div key={n.notificationId} className="sugg-row ask-row-item" id={`fyi-${n.notificationId}`}>
          <RowCheck
            attr="data-ask-check"
            value={n.notificationId}
            checked={selection.has(n.notificationId)}
            label={L(`勾選 ${n.sender.name} 這則`, `Select the one from ${n.sender.name}`)}
            onChange={on => selection.toggle(n.notificationId, on)}
          />
          <div className="sugg-main">
            <label className="ask-head">
              <b>
                <span className="apill ask me">{t('要你回覆')}</span> {n.sender.name}{' '}
                <span className="muted small ask-when">· {agoText(n.createdAt)}</span>
              </b>
            </label>
            <Preview notice={n} onOpenCard={actions.openCard} />
          </div>
          <div className="sugg-actions">
            <Shortcut notice={n} todo={todo} writes={writes} actions={actions} />
            <button
              type="button"
              className="btn small"
              data-note-ack={n.notificationId}
              onClick={() => void writes.ackNotes([n.notificationId])}
            >
              {L('不用回', 'No reply needed')}
            </button>
          </div>
          {!n.flowAction && !n.sender.cloud && me && (
            <ConfirmReply messageId={n.messageId} me={me} writes={writes} />
          )}
        </div>
      ))}
    </Section>
  );
}
interface Props {
  items: Notice[];
  me?: Me;
  todo: Todo;
  writes: InboxWrites;
  actions: InboxActions;
}

/** 收合 2 行（CSS 截），點一下就地展開全文。通知的 preview 是截短的，舊版顯示原文，這裡抓原文 */
function Preview({ notice: n, onOpenCard }: { notice: Notice; onOpenCard: (cardId: string) => void }) {
  const [open, setOpen] = useState(false);
  const [clamp, setClamp] = useState(false);
  const text = useRef<HTMLSpanElement>(null);
  const full = useQuery({
    queryKey: [...keys.messages(), 'one', n.messageId] as const,
    queryFn: () => api<{ text?: string }>(`/api/messages/${encodeURIComponent(n.messageId)}`),
    staleTime: Infinity,
  });
  const shown = askShown(full.data?.text || n.preview || '', open);
  useLayoutEffect(() => {
    const el = text.current;
    if (!el || open) return;
    // 量得到高度（頁面顯示、寬度改變）才判斷有沒有被截掉
    const observer = new ResizeObserver(() => setClamp(el.scrollHeight > el.clientHeight + 1));
    observer.observe(el);
    return () => observer.disconnect();
  }, [shown, open]);
  return (
    <div
      className={`ask-pv${open ? ' open' : ''}${clamp && !open ? ' clamp' : ''}`}
      role="button"
      tabIndex={0}
      data-ask-pv={n.notificationId}
      data-m={n.messageId}
      aria-expanded={open}
      title={open ? t('點一下收合') : t('點一下看全文')}
      onClick={() => setOpen(!open)}
      onKeyDown={e => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        setOpen(!open);
      }}
    >
      <span className="ask-pv-t" ref={text}>
        <CardText text={shown} onOpenCard={id => onOpenCard(id)} plain />
      </span>
      <span className="ask-more" aria-hidden="true">
        {open ? t('收合 ▴') : t('… 展開')}
      </span>
    </div>
  );
}

const FLOW_LABEL: Record<string, string> = {
  choose: '去選 ›',
  approve: '去按同意 ›',
  do: '去做 ›',
  draft: '去看草稿 ›',
};

function Shortcut({ notice: n, todo, writes, actions }: Omit<Props, 'items'> & { notice: Notice }) {
  const cards = new Map(todo.input.cards.map(c => [c.cardId, c]));
  const cardId = n.cardIds?.[0] || cardRefsIn(n.preview ?? '', cards, todo.input.projectCodes)[0];
  if (n.sender.cloud && (n.preview ?? '').trimStart().startsWith('[受阻] 這輪用到上限'))
    return <CloudLimit notice={n} writes={writes} actions={actions} />;
  if (n.flowAction && cardId)
    return (
      <button
        type="button"
        className="btn small primary"
        data-flow-goto={cardId}
        data-flow-step={n.flowStep || ''}
        onClick={() => actions.openCard(cardId, n.flowStep || undefined)}
      >
        {t(FLOW_LABEL[n.flowAction] || '去處理 ›')}
      </button>
    );
  if (n.cardIds?.length === 1)
    return (
      <button
        type="button"
        className="btn small"
        data-card-goto={n.cardIds[0]}
        onClick={() => actions.openCard(n.cardIds![0]!)}
      >
        {t(`開 ${n.cardIds[0]} ›`)}
      </button>
    );
  return (
    <button
      type="button"
      className="btn small"
      data-note-goto={n.messageId}
      onClick={() => actions.goMessages(n.project)}
    >
      {t('到訊息 ›')}
    </button>
  );
}

function CloudLimit({
  notice: n,
  writes,
  actions,
}: {
  notice: Notice;
  writes: InboxWrites;
  actions: InboxActions;
}) {
  const id = n.sender.participantId;
  async function rerun() {
    try {
      const d = await api<{ started?: boolean }>(`/api/my-ais/${encodeURIComponent(id)}/cloud/run`, {
        method: 'POST',
      });
      toast(d.started ? t('已叫醒，再跑一輪') : t('它正在跑，這輪結束會接著處理'));
      await writes.ackNotes([n.notificationId]);
    } catch (err) {
      toast((err as Error).message);
    }
  }
  return (
    <>
      <button type="button" className="btn small primary" data-cloud-rerun={id} onClick={() => void rerun()}>
        {t('再跑一輪')}
      </button>
      <button type="button" className="btn small" data-cloud-limit={id} onClick={actions.goMyAi}>
        {t('改每輪上限')}
      </button>
      <button
        type="button"
        className="btn small"
        data-note-ack={n.notificationId}
        onClick={() => void writes.ackNotes([n.notificationId])}
      >
        {t('先不用')}
      </button>
    </>
  );
}
