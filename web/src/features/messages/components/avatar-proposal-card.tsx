// 頭像提案卡：現在 → 新的；只有被產圖的本人能按「套用為頭像」「不要」（舊版 apCard）
import { useParticipants } from '../../../shared/api/queries';
import type { Participant } from '../../../shared/api/types';
import { t } from '../../../shared/i18n';
import { Avatar } from '../../../shared/ui/avatar';
import { useAvatarProposal, useProposalImage } from '../dm-queries';
import type { DmMessage } from '../types';

const DONE: Record<string, string> = {
  applied: '✓ 已套用為頭像',
  skipped: '已略過，圖已刪掉',
  expired: '已過期（24 小時沒處理），圖已刪掉',
};
const pad = (n: number) => String(n).padStart(2, '0');
const fmtTime = (iso: string) => {
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
};

interface Props {
  message: DmMessage;
  aiId: string;
  meId: string;
  human: boolean;
}

export function AvatarProposalCard({ message, aiId, meId, human }: Props) {
  const p = message.proposal!;
  const people = useParticipants().data ?? [];
  const action = useAvatarProposal(aiId);
  const pending = p.status === 'pending';
  const image = useProposalImage(p.proposalId, pending);
  const note = message.text.replace(/^\[頭像提案 [^\]]+\]\s*/, '');
  const ownerId = p.forSelf ? message.from.participantId : meId;
  const who: Participant = people.find(x => x.participantId === ownerId) ?? {
    participantId: ownerId,
    name: message.from.name ?? '',
    memberType: p.forSelf ? 'ai' : 'human',
  };

  return (
    <div className={`ap-card${pending ? '' : ' done'}`}>
      <b>{p.forSelf ? t(`${message.from.name} 自己的頭像提案`) : t('頭像提案')}</b>
      {note && <div className="ap-note">{note}</div>}
      {pending && (
        <div className="ap-row">
          <span className="ap-av" title={t('現在')}>
            <Avatar of={who} />
          </span>
          <span aria-hidden="true">→</span>
          <span
            className={`avatar ${p.forSelf ? 'ai' : 'human'} ap-new${image ? ' img-on' : ''}`}
            data-ap-img={p.proposalId}
            role="img"
            aria-label={t('新的頭像')}
            style={image ? { backgroundImage: `url("${image}")` } : undefined}
          />
        </div>
      )}
      {pending && human ? (
        <div className="ap-acts">
          <button
            type="button"
            className="btn small primary"
            data-ap-apply={p.proposalId}
            disabled={action.isPending}
            onClick={() => action.mutate({ id: p.proposalId, apply: true })}
          >
            {t('套用為頭像')}
          </button>
          <button
            type="button"
            className="btn small"
            data-ap-skip={p.proposalId}
            disabled={action.isPending}
            onClick={() => action.mutate({ id: p.proposalId, apply: false })}
          >
            {t('不要')}
          </button>
          <span className="muted small">{t(`${fmtTime(p.expiresAt)} 前有效`)}</span>
        </div>
      ) : (
        <span className="muted small">{t(DONE[p.status] ?? '')}</span>
      )}
    </div>
  );
}
