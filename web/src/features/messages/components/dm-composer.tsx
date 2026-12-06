// 私訊輸入區（舊版 .dm-comp、dmSend）
import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../../../shared/api/api';
import { keys } from '../../../shared/api/keys';
import { CardPicker } from '../../../shared/card-pick';
import { t } from '../../../shared/i18n';
import { toast } from '../../../shared/ui/toast';
import { clearDmPrefill } from '../dm-store';

// 手機的 Enter 是換行；沒有精準指標的無頭瀏覽器只看是不是觸控、窄畫面
const isDesktop = () =>
  matchMedia('(hover: hover) and (pointer: fine)').matches ||
  (!matchMedia('(pointer: coarse)').matches && !matchMedia('(max-width: 640px)').matches);

const newRequestId = () => `req_web_${crypto.randomUUID?.() ?? `${Date.now()}_${Math.random()}`}`;

interface Props {
  aiId: string;
  name: string;
  project: string;
  /** 我的專案：# 卡片選單只列這些 */
  myProjects: string[];
  /** 對話讀到了沒（讀到才知道能不能送） */
  loaded: boolean;
  canSend: boolean;
  prefill: string;
  onSent: () => void;
}

export function DmComposer(props: Props) {
  const { aiId, name, project, loaded, canSend, prefill } = props;
  const qc = useQueryClient();
  const input = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);

  // 別區帶來的開頭：讀到對話、能送出才打上去
  const [taken, setTaken] = useState('');
  if (loaded && canSend && prefill && prefill !== taken) {
    setTaken(prefill);
    setText(prefill);
  }
  // 打開時電腦直接進輸入框，游標放在開頭文字後面
  const focused = useRef(false);
  useEffect(() => {
    const box = input.current;
    if (!loaded || !box) return;
    if (!focused.current && isDesktop()) box.focus();
    focused.current = true;
    if (!prefill) return;
    clearDmPrefill();
    box.focus();
    box.setSelectionRange(box.value.length, box.value.length);
  }, [loaded, prefill]);

  async function send() {
    const body = text.trim();
    if (!body || !canSend || sending) return;
    setSending(true);
    try {
      await api('/api/dm', {
        method: 'POST',
        body: { aiId, text: body, requestId: newRequestId(), project },
      });
      setText('');
      await qc.invalidateQueries({ queryKey: ['dm-thread', aiId] });
      void qc.invalidateQueries({ queryKey: keys.dmSummary() });
      props.onSent();
    } catch (err) {
      toast((err as Error).message);
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="dm-comp">
      <div className="inl-field dm-field">
        <textarea
          id="dm-input"
          ref={input}
          rows={2}
          maxLength={2000}
          disabled={!canSend}
          placeholder={t(`私訊 ${name}…`)}
          aria-label={t('私訊內容')}
          value={text}
          onChange={e => setText(e.target.value)}
          onKeyDown={e => {
            // 跟群組一樣：電腦按 Enter 送出、Shift+Enter 換行
            if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing || e.keyCode === 229) return;
            if (e.defaultPrevented || !isDesktop()) return;
            e.preventDefault();
            void send();
          }}
        />
        <CardPicker id="dm-card-list" allProjects mine={props.myProjects} />
      </div>
      <button
        id="dm-send"
        type="button"
        className="btn primary send"
        disabled={!canSend || sending}
        onClick={() => void send()}
      >
        {t('送出')}
      </button>
    </div>
  );
}
