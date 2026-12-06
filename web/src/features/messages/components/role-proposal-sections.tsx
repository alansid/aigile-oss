import { L, t } from '../../../shared/i18n';
import { RP_TEXT, rpChanged, rpValue, type RpEdits } from '../role-proposal';
import type { RoleProposal, RpField } from '../types';

export const EditedDot = () => <i className="rp-dot" title={t('改過')} />;

/** 彈窗的五段：唯讀（超過 3 行截斷）或表單 */
export function RoleProposalSections({
  proposal: p,
  editing,
  edits,
  onEdit,
  open,
  long,
  onToggle,
}: {
  proposal: RoleProposal;
  editing: boolean;
  edits: RpEdits;
  onEdit: (field: RpField, value: string) => void;
  open: RpField[];
  long: RpField[];
  onToggle: (field: RpField) => void;
}) {
  return RP_TEXT().map(([field, label]) => {
    const value = rpValue(p, edits, field);
    if (editing)
      return (
        <label className="rp-sec" key={field}>
          <span className="rp-lab">
            {label}
            {rpChanged(p, edits, field) && <EditedDot />}
          </span>
          <textarea
            data-rp-f={field}
            maxLength={1000}
            rows={2}
            value={value}
            onChange={e => onEdit(field, e.target.value)}
          />
          <span className="rp-cnt">{value.length}/1000</span>
        </label>
      );
    const isOpen = open.includes(field);
    return (
      <section className="rp-sec" key={`view-${field}`}>
        <h3 className="rp-lab">{label}</h3>
        <p className={`rp-txt${isOpen ? ' open' : ''}`} data-rp-txt={field}>
          {value}
        </p>
        <button
          type="button"
          className="link small rp-more"
          data-rp-more={field}
          hidden={!long.includes(field)}
          aria-expanded={isOpen}
          onClick={() => onToggle(field)}
        >
          {isOpen ? L('收起 ▴', 'Hide ▴') : t('展開 ▾')}
        </button>
      </section>
    );
  });
}
