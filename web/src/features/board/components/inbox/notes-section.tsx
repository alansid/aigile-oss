// 給你知道的：安全／帳號通知＋不用回的通知
import type { ReactNode } from 'react';
import { useParticipants } from '../../../../shared/api/queries';
import { L, t } from '../../../../shared/i18n';
import type { Participant } from '../../../../shared/api/types';
import type { AccountNotice, Notice, Todo } from '../../../../shared/todo';
import { Avatar } from '../../../../shared/ui/avatar';
import { fmtDate, fmtTime } from '../../format';
import { securityText } from '../../inbox-logic';
import type { InboxWrites } from '../../inbox-queries';
import type { InboxActions } from '../../inbox-types';

const REASONS: Record<string, [string, string]> = {
  mention: ['me', '指定給我'],
  reply: ['reply', '回覆我'],
  all: ['all', '全體通知'],
};

export function NotesSection({ list, account, more, todo, writes, actions, openQa }: Props) {
  if (!list.length && !account.length) return null;
  return (
    <section className="wsugg">
      <div className="wsugg-head">
        <span className="wdot" />
        <h3>{t('給你知道的')}</h3>
        <span className="wcount">{list.length + account.length}</span>
        <span className="grow" />
        {!!list.length && (
          <button
            type="button"
            className="btn small"
            data-note-ackall=""
            onClick={() =>
              void writes.ackNotes(
                list.map(n => n.notificationId),
                t('已全部標為已讀'),
              )
            }
          >
            {t('全部標為已讀')}
          </button>
        )}
      </div>
      {account.map(n => (
        <SecurityNote key={n.id} notice={n} writes={writes} actions={actions} />
      ))}
      {list.map(n => (
        <NoteRow
          key={n.notificationId}
          notice={n}
          todo={todo}
          writes={writes}
          actions={actions}
          openQa={openQa}
        />
      ))}
      {!!more && (
        <p className="muted small notes-more">{t(`只顯示最新 50 則，還有 ${more} 則較舊的通知。`)}</p>
      )}
    </section>
  );
}
interface Props {
  list: Notice[];
  account: AccountNotice[];
  more: number;
  todo: Todo;
  writes: InboxWrites;
  actions: InboxActions;
  openQa: (id: string) => void;
}

function NoteRow({
  notice: n,
  todo,
  writes,
  actions,
  openQa,
}: Pick<Props, 'todo' | 'writes' | 'actions' | 'openQa'> & { notice: Notice }) {
  const people = useParticipants().data ?? [];
  const who = people.find(p => p.participantId === n.sender.participantId) || {
    ...n.sender,
    memberType: 'human' as const,
  };
  const change = n.memberRoleChange;
  let preview = n.preview ?? '';
  if (n.reasons?.includes('profileIntro')) preview = L('你的介紹已更新', 'Your introduction was updated');
  if (change) {
    const project = todo.projects.name(n.project ?? '');
    const name = n.sender.name;
    const details: string[] = [];
    if (change.role !== null)
      details.push(
        L(
          `${name} 改了你在「${project}」的角色：${change.role || '未設定'}`,
          `${name} changed your role in "${project}": ${change.role || 'Not set'}`,
        ),
      );
    if (change.responsibility !== null)
      details.push(
        L(
          `${name} 改了你在「${project}」負責的事：${change.responsibility || '未填寫'}`,
          `${name} changed what you're responsible for in "${project}": ${change.responsibility || 'Not set'}`,
        ),
      );
    preview = details.join(L('。', ' · '));
  }
  // 流程問答的通知，給一個「打開」
  // 通知寫「請開：/ask/q_N」；提醒那種後面還接一行「（平台自動提醒）」，所以連結不一定在最後
  const askId = /\/ask\/(q_\d+)(?=\s|$)/.exec(preview)?.[1];
  if (askId) preview = preview.replace(/(?:請開(?:回答頁)?[：:])?\/ask\/q_\d+/, '');
  async function open() {
    await writes.ackNotes([n.notificationId]);
    if (n.reasons?.includes('profileIntro')) return actions.profile();
    if (change) return actions.memberRoles(n.project ?? '');
    actions.goMessages(n.project);
  }
  return (
    <div className="sugg-row fyi-row" id={`fyi-${n.notificationId}`}>
      <span className="ndot" aria-hidden="true" />
      <Avatar of={who as Participant} />
      <button
        type="button"
        className="fyi-main"
        data-note-goto={n.messageId}
        data-n={n.notificationId}
        data-role-project={change ? n.project : undefined}
        aria-label={L(
          `未讀，${n.sender.name}，${fmtTime(n.createdAt)}：${preview}。查看`,
          `Unread, ${n.sender.name}, ${fmtTime(n.createdAt)}: ${preview}. View`,
        )}
        onClick={() => void open()}
      >
        <span className="fyi-top">
          <b>{n.sender.name}</b>
          {n.ask === false ? (
            <span className="apill fyi me">{t('知會你')}</span>
          ) : (
            n.reasons?.map(r =>
              REASONS[r] ? (
                <span key={r} className={`tag ${REASONS[r][0]}`}>
                  {t(REASONS[r][1])}
                </span>
              ) : null,
            )
          )}
          <span className="msg-time">{fmtTime(n.createdAt)}</span>
        </span>
        <span className="fyi-text">{preview.replace(/\s+/g, ' ')}</span>
      </button>
      {askId && (
        <a
          className="link"
          href={`/ask/${askId}`}
          data-flow-qa={askId}
          onClick={e => {
            e.preventDefault();
            openQa(askId);
          }}
        >
          {L('打開', 'Open')}
        </a>
      )}
      <button
        type="button"
        className="fyi-read"
        data-note-ack={n.notificationId}
        aria-label={t(`${n.sender.name} 這則標為已讀`)}
        onClick={() => void writes.ackNotes([n.notificationId])}
      >
        {t('已讀')}
      </button>
    </div>
  );
}

const JOIN_HINT: Record<string, [string, string]> = {
  join_request: ['🙋', '核准或拒絕：'],
  join_approved: ['✅', '側欄已經有這個專案。'],
};

function SecurityNote({
  notice: n,
  writes,
  actions,
}: Pick<Props, 'writes' | 'actions'> & { notice: AccountNotice }) {
  const when = fmtDate(n.createdAt);
  let icon = '🔒';
  let text: string;
  let hint: string;
  let action: ReactNode = null;
  if (n.kind.startsWith('join_')) {
    const [ico, joinHint] = JOIN_HINT[n.kind] ?? ['📮', '可以改寫想做什麼，隨時再申請。'];
    icon = ico;
    text = `${n.detail} · ${when}`;
    hint = t(joinHint);
    if (n.kind !== 'join_approved')
      action = (
        <button
          type="button"
          className="btn small"
          data-join-review={n.kind === 'join_request' ? '' : undefined}
          data-join-open={n.kind === 'join_request' ? undefined : ''}
          onClick={() => actions.joinReview('')}
        >
          {n.kind === 'join_request' ? t('看申請') : t('再申請')}
        </button>
      );
  } else if (n.kind === 'project_deleted' || n.kind === 'project_messages_cleared') {
    icon = '🗑️';
    text =
      n.kind === 'project_deleted'
        ? L(
            `專案「${n.detail}」已移到復原區 · ${when}。`,
            `Project "${n.detail}" was moved to recovery · ${when}.`,
          )
        : L(
            `專案「${n.detail}」的群聊已清空 · ${when}。`,
            `The chat of project "${n.detail}" was cleared · ${when}.`,
          );
    hint = L(
      '不是預期的操作？到復原區查看，或查稽核紀錄。',
      'Unexpected? Check the recovery area or the audit log.',
    );
  } else {
    [text, hint] = securityText(n, when, t);
    if (n.kind !== 'rescue_link')
      action = (
        <button type="button" className="btn small" data-sec-devices="" onClick={actions.devices}>
          {t('我的裝置')}
        </button>
      );
  }
  return (
    <div className="sec-note" id={`sec-${n.id}`}>
      <span className="sec-ico" aria-hidden="true">
        {icon}
      </span>
      <div className="sec-main">
        <span>{text}</span>
        <span className="small">{hint}</span>
      </div>
      <div className="sec-acts">
        {action}
        <button
          type="button"
          className="btn small"
          data-sec-read={n.id}
          onClick={() => void writes.readAccountNotice(n.id)}
        >
          {L('知道了', 'Got it')}
        </button>
      </div>
    </div>
  );
}
