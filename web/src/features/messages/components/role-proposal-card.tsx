import { t } from '../../../shared/i18n';
import { RP_TEXT, rpDoneText, rpUntilText } from '../role-proposal';
import type { RoleProposal } from '../types';

/** 私訊裡的精簡卡；已處理的收成一行 */
export function RoleProposalCard({
  proposal: p,
  human,
  busy,
  onOpen,
  onSkip,
}: {
  proposal: RoleProposal;
  human: boolean;
  busy: boolean;
  onOpen: (id: string) => void;
  onSkip: (id: string) => void;
}) {
  const id = p.proposalId;
  const open = (primary: boolean, label: string) => (
    <button
      type="button"
      className={primary ? 'btn small primary' : 'link small'}
      data-rp-open={id}
      aria-haspopup="dialog"
      onClick={() => onOpen(id)}
    >
      {label}
    </button>
  );
  if (p.status !== 'pending')
    return (
      <div className="rp-card done" data-rp-card={id}>
        <span className="rp-done">{rpDoneText(p)}</span>
        {open(false, t('看內容 ▾'))}
      </div>
    );
  return (
    <div className="rp-card" data-rp-card={id}>
      <div className="rp-head">{t(`角色提案 · 只用在「${p.projectName}」`)}</div>
      <div className="rp-main">
        <div className="rp-name">
          <b>{p.draft.role}</b>
          <span className="rp-key">{p.draft.key}</span>
        </div>
        <p className="rp-sum">{p.draft.duties}</p>
        <div className="rp-chips">
          {RP_TEXT().map(([field, label]) => (
            <span key={field}>{label}</span>
          ))}
        </div>
      </div>
      <div className="ap-acts">
        {open(true, t('打開提案'))}
        {human && (
          <button
            type="button"
            className="btn small"
            data-rp-skip={id}
            disabled={busy}
            onClick={() => onSkip(id)}
          >
            {t('不要')}
          </button>
        )}
        <span className="muted small rp-until">{rpUntilText(p)}</span>
      </div>
    </div>
  );
}
