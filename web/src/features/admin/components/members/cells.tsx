// 成員表格的欄位：角色、唯讀、專案負責人、移出（照舊版 pmRoleCell、pmRoCell、pmLeadCell、pmActCell）
import { L, lang } from '../../../../shared/i18n';
import { isReadOnly } from '../../../../shared/permissions/members';
import { Select, type SelectOption } from '../../../../shared/ui/select';
import type { AdminParticipant } from '../../types';
import { roleIn, type Perm } from './model';

export interface CellProps {
  perm: Perm;
  person: AdminParticipant;
  project: string;
}

export function Marked({ text, q }: { text: string; q: string }) {
  const i = q ? text.toLowerCase().indexOf(q) : -1;
  if (i < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)}
      <mark>{text.slice(i, i + q.length)}</mark>
      {text.slice(i + q.length)}
    </>
  );
}

const roleText = (p: AdminParticipant, pj: string) =>
  lang() === 'en' && p.memberType === 'ai' && p.builtinRoleEn ? p.builtinRoleEn : roleIn(p, pj);

export function RoleCell(
  props: CellProps & { choices: SelectOption[]; onRole: (value: string) => void; q?: string },
) {
  const { perm, person: p, project: pj, choices, onRole, q = '' } = props;
  if (p.memberType !== 'human')
    return (
      <span className="pm-ai-role">
        <span data-nt="">
          <Marked text={roleText(p, pj)} q={q} />
        </span>
        {p.roleKey && p.roleKey !== p.role && (
          <span className="muted small">
            {' ('}
            <Marked text={p.roleKey} q={q} />)
          </span>
        )}
      </span>
    );
  const value = perm.cur(p).roles.get(pj) || '';
  if (!perm.canEdit(pj))
    return (
      <span className={`pm-role-tag${value ? '' : ' empty'}`} data-nt={value ? '' : undefined}>
        {value || L('未設定角色', 'No role set')}
      </span>
    );
  const changed = value !== (perm.base(p).roles.get(pj) || '');
  const options = choices.some(o => o.value === value)
    ? choices
    : [...choices, { value, label: value, keep: true }];
  const name = perm.env.projName(pj);
  return (
    <Select
      label={L(`${p.name} 在${name}的角色`, `${p.name}'s role in ${name}`)}
      className={[changed && 'chg', !value && 'pm-role-empty'].filter(Boolean).join(' ') || undefined}
      value={value}
      options={options}
      onChange={onRole}
    />
  );
}

export type ReadOnlyMap = Record<string, string[]> | undefined;

/** 人類列的「設唯讀／唯讀」；AI 跟著主人（只顯示） */
export function RoCell(
  props: CellProps & { readOnly: ReadOnlyMap; isNew?: boolean; onToggle: (on: boolean) => void },
) {
  const { perm, person: p, project: pj, readOnly, isNew, onToggle } = props;
  const ro = isReadOnly(readOnly, p, pj);
  const tag = (title?: string) => (
    <span className="pill-tag ro-tag" title={title}>
      {L('唯讀', 'View-only')}
    </span>
  );
  if (p.memberType !== 'human')
    return ro
      ? tag(
          L('主人在這個專案是唯讀，AI 跟著唯讀', 'The owner is view-only in this project, so the AI is too'),
        )
      : null;
  const can =
    perm.canEdit(pj) &&
    !isNew &&
    !perm.env.adminIds.includes(p.participantId) &&
    !perm.env.leaders[pj]?.includes(p.participantId);
  if (!can) return ro ? tag() : null;
  return (
    <button
      type="button"
      className={`pm-ro-btn${ro ? ' on' : ''}`}
      data-pm-ro={p.participantId}
      aria-pressed={ro}
      title={
        ro
          ? L('改回一般成員', 'Restore to regular member')
          : L('設成唯讀：只能看，不能發訊息或操作', 'Set view-only: can look, cannot post or act')
      }
      onClick={() => onToggle(!ro)}
    >
      {ro ? L('唯讀', 'View-only') : L('改成唯讀', 'Make view-only')}
    </button>
  );
}

const Dash = ({ title }: { title?: string }) => (
  <span className="muted" title={title}>
    —
  </span>
);

export function LeadCell({ perm, person: p, project: pj, onStar }: CellProps & { onStar: () => void }) {
  const lead = perm.cur(p).leaders.has(pj);
  const changed = lead !== perm.base(p).leaders.has(pj);
  if (p.memberType !== 'human') return <Dash />;
  if (perm.env.adminIds.includes(p.participantId))
    return <Dash title={L('管理員本來就能管所有專案', 'The admin already manages every project')} />;
  const name = perm.env.projName(pj);
  if (perm.env.isAdmin && !perm.cross(p))
    return (
      <button
        type="button"
        className={`pm-star on-${lead}${changed ? ' chg' : ''}`}
        data-pm-star={p.participantId}
        aria-pressed={lead}
        aria-label={L(`${p.name} 是${name} 的專案負責人`, `${p.name} is project lead of ${name}`)}
        title={
          lead ? L('取消專案負責人', 'Remove as project lead') : L('設為專案負責人', 'Make project lead')
        }
        onClick={onStar}
      >
        {lead ? '★' : '☆'}
      </button>
    );
  return lead ? (
    <span className="pm-star-ro" aria-label={L('專案負責人', 'Project lead')}>
      ★
    </span>
  ) : (
    <Dash />
  );
}

function Lock({ why }: { why: string }) {
  return (
    <span className="pm-lock" role="img" aria-label={why} title={why}>
      <svg
        className="ui-ico"
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
      >
        <rect x="5" y="11" width="14" height="9" rx="2" />
        <path d="M8 11V8a4 4 0 0 1 8 0v3" />
      </svg>
    </span>
  );
}

export function ActCell(props: CellProps & { crossWhere: string; onRemove: () => void }) {
  const { perm, person: p, project: pj, crossWhere, onRemove } = props;
  if (perm.env.adminIds.includes(p.participantId))
    return <Lock why={L('管理員自動在所有專案', 'The admin is in every project')} />;
  if (perm.cross(p))
    return (
      <Lock
        why={L(
          `跨專案角色自動在所有專案；要移出請先${crossWhere}關掉跨專案角色`,
          'Cross-project roles are in every project; turn the cross-project role off first',
        )}
      />
    );
  if (perm.canRemove(p, pj)) {
    const name = perm.env.projName(pj);
    return (
      <button
        type="button"
        className="btn icon pm-x"
        data-pm-rm={p.participantId}
        aria-label={L(`把 ${p.name} 移出${name}`, `Remove ${p.name} from ${name}`)}
        title={L('移出', 'Remove')}
        onClick={onRemove}
      >
        ✕
      </button>
    );
  }
  return p.participantId === perm.env.meId ? (
    <Lock why={L('自己不能移出', 'You cannot remove yourself')} />
  ) : (
    <Dash />
  );
}

export function TableHead({ first }: { first: string }) {
  return (
    <thead>
      <tr>
        <th scope="col">{first}</th>
        <th scope="col" className="c-role">
          {L('角色', 'Role')}
        </th>
        <th scope="col" className="c-lead">
          {L('專案負責人', 'Lead')}
        </th>
        <th scope="col" className="c-act">
          {L('移出', 'Remove')}
        </th>
      </tr>
    </thead>
  );
}
