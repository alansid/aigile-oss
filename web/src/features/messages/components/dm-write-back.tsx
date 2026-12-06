// AI 的私訊提到卡片時：「↗ 寫回 卡號」把內容發到群組（舊版 data-dm-wb）
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../../shared/api/api';
import { keys } from '../../../shared/api/keys';
import { t } from '../../../shared/i18n';
import { useLive } from '../../../shared/live';
import { toast } from '../../../shared/ui/toast';

const requestId = () => `req_web_${crypto.randomUUID?.() ?? `${Date.now()}_${Math.random()}`}`;

interface Props {
  text: string;
  cards: string[];
  /** 這張卡的留言要發到哪個專案 */
  projectOf: (cardId: string) => string;
}

export function DmWriteBack({ text, cards, projectOf }: Props) {
  const [card, setCard] = useState<string | null>(null);
  const [draft, setDraft] = useState(text);
  const qc = useQueryClient();
  const live = useLive();
  const send = useMutation({
    mutationFn: (to: string) =>
      api('/api/messages', {
        method: 'POST',
        body: {
          text: `[回覆] ${to}（來自私訊）：${draft.trim()}`,
          cardId: to,
          requestId: requestId(),
          project: projectOf(to),
        },
      }),
    onSuccess: (_res, to) => {
      toast(t(`已寫回 ${to}`));
      setCard(null);
      live?.pullSoon();
      void qc.invalidateQueries({ queryKey: keys.cardDetail(to) });
    },
    onError: (error: Error) => toast(error.message),
  });

  return (
    <>
      {cards.map(c => (
        <button
          key={c}
          type="button"
          className="dm-wb"
          data-dm-wb
          data-card-id={c}
          onClick={() => {
            setCard(c);
            setDraft(text);
          }}
        >
          {t(`↗ 寫回 ${c}`)}
        </button>
      ))}
      {card && (
        <div className="dm-wb-box">
          <label className="small">
            {t(`寫回 ${card} 的留言（發到群組時標「來自私訊」，可以先改字）`)}
            <textarea
              id="dm-wb-text"
              rows={3}
              maxLength={1900}
              autoFocus
              value={draft}
              onChange={e => setDraft(e.target.value)}
            />
          </label>
          <div className="row end">
            <button type="button" className="btn small" data-dm-wb-cancel onClick={() => setCard(null)}>
              {t('取消')}
            </button>
            <button
              type="button"
              className="btn small primary"
              data-dm-wb-go
              disabled={send.isPending}
              onClick={() => draft.trim() && send.mutate(card)}
            >
              {t('寫回')}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
