// 「@名字」對到多位時問要叫誰（舊版 drawAmbig）；候選人由伺服器的 AMBIGUOUS_MENTION 給
import { L } from '../../../shared/i18n';

export interface Ambiguity {
  name: string;
  candidates: { participantId: string; name: string; shortCode: string; memberType: string; role?: string }[];
}

/** 把沒帶代號的「@名字」換掉；已經帶 ·代號的不動 */
export function replaceAmbiguous(text: string, name: string, replacement: string) {
  const tag = '@' + name;
  let out = '';
  let i = 0;
  while (i < text.length) {
    const hit = text.slice(i, i + tag.length).toLowerCase() === tag.toLowerCase();
    if (hit && text[i + tag.length] !== '·') {
      out += replacement;
      i += tag.length;
    } else out += text[i++];
  }
  return out;
}

export function AmbiguousMention({
  value,
  onPick,
  onClose,
  ownerOf,
}: {
  value: Ambiguity;
  /** AI 的主人名字 */
  ownerOf?: (participantId: string) => string | undefined;
  onPick: (replacement: string) => void;
  onClose: () => void;
}) {
  const { name, candidates } = value;
  const n = candidates.length;
  const at = (c: Ambiguity['candidates'][number]) => `@${c.name}·${c.shortCode}`;
  return (
    <div
      id="composer-ambig"
      className="mention-ambig"
      role="region"
      aria-label={L('選擇要叫哪一位', 'Choose who to mention')}
    >
      <span className="amb-title">
        {L(`「@${name}」有 ${n} 位，要叫誰？`, `${n} people match "@${name}" — who should be notified?`)}
      </span>
      <div className="amb-acts">
        {candidates.map(c => (
          <button
            key={c.participantId}
            type="button"
            className="btn small amb-pick"
            data-amb-pick={c.participantId}
            onClick={() => onPick(at(c))}
          >
            <span>
              {c.name}·{c.shortCode}
            </span>
            {L('（', ' (')}
            {[
              c.memberType === 'ai' ? 'AI' : L('人', 'Human'),
              c.role,
              ownerOf?.(c.participantId) &&
                L(`${ownerOf(c.participantId)} 的 AI`, `${ownerOf(c.participantId)}'s AI`),
            ]
              .filter(Boolean)
              .join(' · ')}
            {L('）', ')')}
          </button>
        ))}
        <button
          type="button"
          className="btn small primary"
          data-amb-all
          onClick={() => onPick(candidates.map(at).join(' '))}
        >
          {n === 2 ? L('兩位都叫', 'Mention both') : L(`全部 ${n} 位都叫`, `Mention all ${n}`)}
        </button>
        <button type="button" className="btn small" data-amb-close onClick={onClose}>
          {L('取消', 'Cancel')}
        </button>
      </div>
    </div>
  );
}
