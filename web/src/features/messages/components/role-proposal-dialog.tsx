import { useCallback, useEffect, useRef, useState } from 'react';
import { t } from '../../../shared/i18n';
import { confirmDialog } from '../../../shared/ui/confirm';
import { Modal } from '../../../shared/ui/modal';
import type { ApiError } from '../../../shared/api/api';
import type { RoleProposalAction } from '../queries';
import { RP_FIELDS, rpChanged, rpDoneText, rpUntilText, rpValue, type RpEdits } from '../role-proposal';
import type { RoleProposal, RpField } from '../types';
import { RoleProposalHead } from './role-proposal-head';
import { RoleProposalSections } from './role-proposal-sections';
import { useRpLayout } from './use-rp-layout';

/** 「打開提案」「看內容」的彈窗：看全文、修改、建立角色 */
export function RoleProposalDialog({
  proposal: p,
  human,
  action,
  onClose,
}: {
  proposal: RoleProposal;
  human: boolean;
  action: RoleProposalAction;
  onClose: () => void;
}) {
  const id = p.proposalId;
  const pending = p.status === 'pending';
  const can = pending && !!p.canCreate;
  const [wantEdit, setWantEdit] = useState(!!(p.canCreate && p.conflict)); // 代碼衝突：直接進修改
  const [edits, setEdits] = useState<RpEdits>({});
  const [conflict, setConflict] = useState(p.conflict ?? '');
  const [open, setOpen] = useState<RpField[]>([]);
  const [focusRound, setFocusRound] = useState(0);
  const editing = can && wantEdit;
  const editButton = useRef<HTMLButtonElement>(null);
  const { head, onHead, onBody, long } = useRpLayout(editing);
  const [mounted, setMounted] = useState(false);
  const headMounted = useCallback(
    (element: HTMLDivElement | null) => {
      onHead(element);
      setMounted(!!element);
    },
    [onHead],
  );
  const cut = long.some(field => !open.includes(field));

  // 開窗、切換修改、代碼衝突時把游標放好
  useEffect(() => {
    const title = head.current;
    if (!title) return;
    if (editing) {
      const input = title.querySelector<HTMLInputElement>(`[data-rp-f="${conflict ? 'key' : 'role'}"]`);
      input?.focus();
      if (conflict) input?.select();
    } else (editButton.current ?? title.querySelector<HTMLButtonElement>('.modal-x'))?.focus();
    // 只在換模式時搬游標，打字中不動
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounted, editing, focusRound]);

  const edit = (field: RpField, value: string) => setEdits(old => ({ ...old, [field]: value }));

  async function tryClose() {
    if (editing && RP_FIELDS.some(field => rpChanged(p, edits, field))) {
      const discard = await confirmDialog({
        title: t('要放棄修改嗎？'),
        message: t('剛剛改的內容還沒送出，關掉就不見了。'),
        confirmText: t('放棄修改'),
        cancelText: t('繼續修改'),
        danger: true,
      });
      if (!discard) return;
    }
    onClose();
  }

  function create() {
    // 沒改的段送原文
    const send = Object.fromEntries(RP_FIELDS.map(field => [field, rpValue(p, edits, field).trim()]));
    action.mutate(
      { id, action: 'create', body: send },
      {
        onError: error => {
          if ((error as ApiError).code !== 'ROLE_CONFLICT') return;
          setConflict(error.message);
          setWantEdit(true);
          setFocusRound(n => n + 1);
        },
      },
    );
  }

  const skip = (
    <button
      type="button"
      className="btn small"
      data-rp-skip={id}
      disabled={action.isPending}
      onClick={() => action.mutate({ id, action: 'skip' })}
    >
      {t('不要')}
    </button>
  );
  const until = <span className="muted small rp-until">{rpUntilText(p)}</span>;
  const foot = can ? (
    <>
      <button
        type="button"
        className="btn small primary"
        data-rp-create={id}
        disabled={action.isPending}
        onClick={create}
      >
        {t('建立角色')}
      </button>
      {editing ? (
        <button
          type="button"
          className="btn small"
          data-rp-cancel
          onClick={() => {
            setEdits({});
            setOpen([]);
            setWantEdit(false);
          }}
        >
          {t('取消修改')}
        </button>
      ) : (
        skip
      )}
      {until}
    </>
  ) : pending && human ? (
    <>
      <span className="muted small">{t(`只有「${p.projectName}」的負責人／管理員能按「建立角色」`)}</span>
      {skip}
    </>
  ) : pending ? (
    until
  ) : (
    <span className="muted small">{rpDoneText(p)}</span>
  );

  return (
    <Modal
      title={p.draft.role ?? ''}
      size={`form rp-modal${editing ? ' rp-editing' : ''}`}
      footClass="rp-foot"
      foot={foot}
      onClose={() => void tryClose()}
      onHead={headMounted}
      onBody={onBody}
      contentProps={{ 'data-rp-card': id }}
      onOpenAutoFocus={e => e.preventDefault()}
      head={
        <RoleProposalHead proposal={p} editing={editing} edits={edits} conflict={conflict} onEdit={edit} />
      }
      actions={
        <div className="modal-actions">
          {!editing && (
            <>
              <button
                type="button"
                className="btn small"
                data-rp-all
                hidden={!cut}
                onClick={() => {
                  setOpen(RP_FIELDS);
                  editButton.current?.focus();
                }}
              >
                {t('全部展開')}
              </button>
              {can && (
                <button
                  type="button"
                  className="btn small"
                  data-rp-edit
                  ref={editButton}
                  onClick={() => setWantEdit(true)}
                >
                  {t('✎ 修改')}
                </button>
              )}
            </>
          )}
        </div>
      }
    >
      <RoleProposalSections
        proposal={p}
        editing={editing}
        edits={edits}
        onEdit={edit}
        open={open}
        long={long}
        onToggle={field =>
          setOpen(old => (old.includes(field) ? old.filter(f => f !== field) : [...old, field]))
        }
      />
    </Modal>
  );
}
