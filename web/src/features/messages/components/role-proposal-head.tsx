import { t } from '../../../shared/i18n';
import { ModalTitle } from '../../../shared/ui/modal';
import { rpChanged, rpValue, type RpEdits } from '../role-proposal';
import type { RoleProposal, RpField } from '../types';
import { EditedDot } from './role-proposal-sections';

/** 彈窗標題區：唯讀是名稱＋代碼，修改時換成兩個輸入框 */
export function RoleProposalHead({
  proposal: p,
  editing,
  edits,
  conflict,
  onEdit,
}: {
  proposal: RoleProposal;
  editing: boolean;
  edits: RpEdits;
  conflict: string;
  onEdit: (field: RpField, value: string) => void;
}) {
  const kicker = <p className="rp-kicker">{t(`角色提案 · 只用在「${p.projectName}」`)}</p>;
  if (!editing)
    return (
      <>
        {kicker}
        <ModalTitle asChild>
          <h2 className="rp-title">
            {rpValue(p, edits, 'role')} <span className="rp-key">{rpValue(p, edits, 'key')}</span>
          </h2>
        </ModalTitle>
      </>
    );
  return (
    <>
      {kicker}
      <ModalTitle asChild>
        <h2 className="sr-only">{t('修改角色提案')}</h2>
      </ModalTitle>
      <div className="rp-nk">
        <label>
          <span>
            {t('名稱')}
            {rpChanged(p, edits, 'role') && <EditedDot />}
          </span>
          <input
            data-rp-f="role"
            maxLength={10}
            value={rpValue(p, edits, 'role')}
            onChange={e => onEdit('role', e.target.value)}
          />
        </label>
        <label>
          <span>
            {t('代碼 · 2～4 個英文字母')}
            {rpChanged(p, edits, 'key') && <EditedDot />}
          </span>
          <input
            data-rp-f="key"
            maxLength={4}
            autoCapitalize="characters"
            value={rpValue(p, edits, 'key')}
            onChange={e => {
              // 轉大寫但游標留在原位
              const input = e.target;
              const at = input.selectionStart;
              input.value = input.value.toUpperCase();
              input.setSelectionRange(at, at);
              onEdit('key', input.value);
            }}
          />
        </label>
      </div>
      {conflict && (
        <p className="rp-conflict" role="alert">
          ⚠ {t(conflict)}
        </p>
      )}
    </>
  );
}
