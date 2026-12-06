// 私訊內文：@提及、網址、40 碼 SHA、卡號膠囊（舊版 renderText）
import type { ReactNode } from 'react';
import { useParticipants } from '../../../shared/api/queries';
import { t } from '../../../shared/i18n';
import { copyText } from '../../../shared/ui/copy';
import { toast } from '../../../shared/ui/toast';
import { useCardRefs } from './use-card-refs';

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const URL_PATTERN = String.raw`\bhttps?:\/\/[^\s<]+`;
const SHA_PATTERN = '`[0-9a-f]{40}`|\\b[0-9a-f]{40}\\b';
const CARD_PATTERN = String.raw`\b(?:C-\d{3,}|[A-Z]{2,5}-\d+)\b`;

function Sha({ value }: { value: string }) {
  return (
    <button
      type="button"
      className="sha"
      data-sha={value}
      title={t(`${value}（點一下複製）`)}
      onClick={() => void copyText(value).then(ok => toast(t(ok ? '已複製完整 SHA' : '複製失敗')))}
    >
      {value.slice(0, 7)}
    </button>
  );
}

function CardCapsule({ raw }: { raw: string }) {
  const { byId, loaded, refsIn } = useCardRefs();
  const id = refsIn(raw)[0];
  if (!id) return raw;
  const card = byId.get(id);
  if (!card && !loaded) return id;
  return (
    <button
      type="button"
      className={card ? 'cap' : 'cap cap-miss'}
      data-cap={id}
      data-st={card?.status}
      title={card ? id : t('點一下查看')}
      onClick={() => {
        location.hash = 'card/' + encodeURIComponent(id);
      }}
    >
      {id}
      {card && (
        <>
          <i className="cdot" aria-hidden="true" />
          {t(card.status)}
        </>
      )}
    </button>
  );
}

export function DmText({ text }: { text: string }) {
  const people = useParticipants().data ?? [];
  const names = [
    ...people.filter(p => p.shortCode).map(p => `${p.name}·${p.shortCode}`),
    ...people.map(p => p.name),
    '所有人' /* i18n-ok：比對訊息原文 */,
    '我的所有 AI' /* i18n-ok：比對訊息原文 */,
    'All my AIs',
  ].sort((a, b) => b.length - a.length);
  const mention = `@(?:${names.map(escapeRe).join('|')})(?!·)`;
  const split = new RegExp(`(${[mention, URL_PATTERN, SHA_PATTERN, CARD_PATTERN].join('|')})`, 'g');

  function piece(part: string): ReactNode {
    if (part.startsWith('@')) return <span className="mention">{part}</span>;
    if (/^https?:/.test(part))
      return (
        <a href={part} target="_blank" rel="noopener">
          {part}
        </a>
      );
    if (/^`?[0-9a-f]{40}`?$/.test(part)) return <Sha value={part.replaceAll('`', '')} />;
    return <CardCapsule raw={part} />;
  }

  return (
    <div className="dm-text">
      {text.split(split).map((part, i) => (
        <span key={i}>{i % 2 ? piece(part) : part}</span>
      ))}
    </div>
  );
}
