// 團隊頁的一列成員與「需要注意」的一行（舊版 teamRow／teamWorkLink／teamSummary 的畫面部分）
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../../../shared/api/api';
import { keys } from '../../../shared/api/keys';
import type { Participant } from '../../../shared/api/types';
import { Avatar } from '../../../shared/ui/avatar';
import { confirmDialog } from '../../../shared/ui/confirm';
import { Modal } from '../../../shared/ui/modal';
import { toast } from '../../../shared/ui/toast';
import { MemberTimingReport } from '../../card/components/card-timing-section';
import { PersonalIntroduction } from './personal-introduction';
import { L, aiRoleName, lang } from '../../../shared/i18n';
import { teamRank, type TeamAlert } from '../logic';
import { mcTime } from './model-types';
import { toolName } from './review-eligible';
import type { TeamMemberStatus } from '../types';

export function rankLabel(rank: number): string {
  if (rank === 0) return L('卡住', 'Stuck');
  if (rank === 1) return L('等人決定', 'Awaiting decision');
  if (rank === 2) return L('在做', 'Working');
  if (rank === 3) return L('可能斷線', 'May be offline');
  if (rank === 4) return L('待命', 'Standing by');
  return L('離線', 'Offline');
}

function agoText(iso: string | null | undefined): string {
  const en = lang() === 'en';
  if (!iso) return L('從未上線', 'Never online');
  const min = Math.floor((Date.now() - Date.parse(iso)) / 60_000);
  if (min < 1) return L('剛剛', 'Just now');
  const [count, unit, zh] =
    min < 60
      ? ([min, 'minute', L('分鐘前', 'minutes ago')] as const)
      : min < 1440
        ? ([Math.floor(min / 60), 'hour', L('小時前', 'hours ago')] as const)
        : ([Math.floor(min / 1440), 'day', L('天前', 'days ago')] as const);
  return en ? new Intl.RelativeTimeFormat('en').format(-count, unit) : `${count} ${zh}`;
}

function WorkLink({
  member,
  onOpenCard,
  onOpenMessage,
}: {
  member: TeamMemberStatus;
  onOpenMessage?: (messageId: string) => void;
  onOpenCard: ((cardId: string) => void) | undefined;
}) {
  const s = member.status;
  if (s?.cardId) {
    return (
      <button type="button" className="link" onClick={() => onOpenCard?.(s.cardId!)}>
        {s.cardId} {s.title}
      </button>
    );
  }
  const messageId = s?.messageId;
  if (messageId && teamRank(member) < 3) {
    return onOpenMessage ? (
      <button
        type="button"
        className="link"
        data-team-message={messageId}
        onClick={() => onOpenMessage(messageId)}
      >
        {s.title}
      </button>
    ) : (
      <span>{s.title}</span>
    );
  }
  return <>{member.memberType === 'ai' ? L('沒有在做的卡', 'No active card') : ''}</>;
}

export function TeamAlertRow({
  alert,
  onOpenCard,
  onOpenMessage,
}: {
  alert: TeamAlert;
  onOpenMessage?: (messageId: string) => void;
  onOpenCard: ((cardId: string) => void) | undefined;
}) {
  const { member } = alert;
  if (alert.kind === 'blocked') {
    return (
      <div className="team-alert blocked">
        <span>
          {member.name} · {rankLabel(0)}
        </span>{' '}
        <WorkLink member={member} onOpenCard={onOpenCard} onOpenMessage={onOpenMessage} />
      </div>
    );
  }
  const who = member.memberType === 'ai' ? L('它', 'it') : L('這位成員', 'this member');
  return (
    <div className="team-alert">
      <span>
        {alert.kind === 'unread'
          ? `${member.name} ${L(
              `有 ${alert.count} 則 @ ${who}的訊息還沒看，最早一則`,
              `has ${alert.count} unread mention${alert.count === 1 ? '' : 's'}, oldest`,
            )} ${agoText(alert.since)}`
          : `${member.name} · ${rankLabel(3)} · ${agoText(member.lastSeenAt)}`}
      </span>
    </div>
  );
}

function inactiveReason(m: TeamMemberStatus): string {
  if (m.tokenExpired) return L('Token 已過期', 'Token expired');
  if (m.disabled) return L('已停用', 'Disabled');
  return L('超過 14 天沒出現', 'Not seen for 14 days');
}

/** 工具・模型：模型是 AI 接上、送審、審查時自己回報的 */
function ToolModel({ member: m }: { member: TeamMemberStatus }) {
  const reported = m.aiModel;
  const via = (
    {
      checkin: ['簽到', 'when signing in'],
      request: ['送審', 'when sending for review'],
      review: ['審查', 'when reviewing'],
    } as Record<string, [string, string]>
  )[reported?.via ?? ''] ?? ['回報', 'when reporting'];
  const tool = m.aiTool ? toolName(m.aiTool) : L('工具不明', 'Unknown tool');
  return (
    <p>
      {L('工具・模型：', 'Tool · model: ')}
      {tool} ·{' '}
      {reported ? (
        <>
          {reported.model}
          <span className="muted small">
            {L(
              `（${mcTime(reported.at)} ${via[0]}時回報）`,
              ` (reported at ${mcTime(reported.at)} ${via[1]})`,
            )}
          </span>
        </>
      ) : (
        <>
          <span className="rv-tag unk">{L('模型不明', 'Model unknown')}</span>{' '}
          <span className="muted small">
            {L(
              '這隻 AI 還沒回報模型，更新接入後會自動帶上。',
              "This AI hasn't reported a model yet. It will once its setup is updated.",
            )}
          </span>
        </>
      )}
    </p>
  );
}

export function TeamRow({
  member: m,
  project,
  inactive,
  meId,
  onOpenCard,
  onOpenMessage,
  onDm,
  isDup,
  canTiming,
  timingProjects,
  onOpenOwnedCards,
  onMention,
}: {
  member: TeamMemberStatus;
  project: string;
  inactive: boolean;
  meId?: string;
  onOpenMessage?: (messageId: string) => void;
  onOpenCard: ((cardId: string) => void) | undefined;
  /** 自己名下的 AI、專案有開私訊時才給 */
  onDm?: () => void;
  isDup?: boolean;
  canTiming?: boolean;
  timingProjects?: Array<{ id: string; name: string }>;
  onOpenOwnedCards?: (participantId: string) => void;
  onMention?: (tag: string) => void;
}) {
  const qc = useQueryClient();
  const [showIntro, setShowIntro] = useState(false);
  const [showTiming, setShowTiming] = useState(false);
  const [fsBusy, setFsBusy] = useState(false);
  const ai = m.memberType === 'ai';
  const mTag = isDup && m.shortCode ? `${m.name}#${m.shortCode}` : m.name;
  const rank = teamRank(m);
  const role = (!ai && m.projectRoles ? m.projectRoles[project] : ai ? aiRoleName(m) : m.role) ?? '';
  const state = m.forceStop?.state
    ? L('已強制停止', 'Force stopped')
    : !ai && rank === 4
      ? L('在線', 'Online')
      : rankLabel(rank);
  const noWork = ai ? L('沒有在做的卡', 'No active card') : '—';
  const work = [m.status?.cardId, m.status?.title || noWork].filter(Boolean).join(' ');

  const todo = m.aiState?.backlog ?? [];
  const wakes = m.wakesToday ?? 0;
  const lastWake = m.lastWakeAt ? mcTime(m.lastWakeAt).split(' ').pop() : '';
  const expiry = m.tokenExpiresAt ? mcTime(m.tokenExpiresAt).split(' ')[0] : '';
  const connectionText = m.forceStop?.state
    ? L('已強制停止，不會叫醒它', 'Force stopped; it won’t be woken')
    : m.stale
      ? rankLabel(3)
      : m.standby
        ? L('待命中：有人 @ 它就會醒來', 'Standing by: wakes when mentioned')
        : L('在線', 'Online');
  const canForceStop = ai && !!meId && m.ownerParticipantId === meId && !m.cloud;

  async function toggleForceStop(act: 'stop' | 'resume') {
    const ok = await confirmDialog({
      title:
        act === 'stop'
          ? L(`強制停止 ${m.name}？`, `Force stop ${m.name}?`)
          : L(`恢復 ${m.name}？`, `Resume ${m.name}?`),
      message:
        act === 'stop'
          ? L('停止後不再自動叫醒它，直到你按恢復。', 'It will not be woken until you resume it.')
          : L('恢復後有人指派或 @ 它就會正常叫醒。', 'It will wake normally when mentioned or assigned.'),
      danger: act === 'stop',
      confirmText: act === 'stop' ? L('強制停止', 'Force stop') : L('恢復', 'Resume'),
    });
    if (!ok) return;
    setFsBusy(true);
    try {
      await api(
        `/api/my-ais/${encodeURIComponent(m.participantId)}/${act === 'stop' ? 'force-stop' : 'resume'}`,
        {
          method: 'POST',
          body: {},
        },
      );
      await qc.invalidateQueries({ queryKey: keys.team() });
    } catch (err) {
      toast((err as Error).message);
    } finally {
      setFsBusy(false);
    }
  }
  return (
    <details
      className="project-member"
      data-tm-id={m.participantId}
      data-testid={`team-row-${m.participantId}`}
    >
      <summary>
        <Avatar
          of={
            {
              participantId: m.participantId,
              name: m.name,
              memberType: m.memberType,
              role: m.role,
              avatar: m.avatar ?? undefined,
              imgUrl: m.avatarImg ?? undefined,
            } as Participant
          }
        />{' '}
        <b>
          <span className="tm-name" title={m.name}>
            {m.name}
            {isDup && m.shortCode && <span className="name-code">{m.shortCode}</span>}
          </span>
          <small>{[ai ? 'AI' : L('人', 'Human'), role, m.shortCode].filter(Boolean).join(' · ')}</small>
        </b>
        <span className={`project-chip rank-${inactive ? 'idle' : rank}`}>
          {inactive ? inactiveReason(m) : state}
        </span>
        <span>{inactive ? '' : work}</span>
        <small>{m.isOnline && !ai ? L('在線', 'Online') : agoText(m.lastSeenAt)}</small>
        <span className="member-more">{L('詳情', 'Details')} ▾</span>
        <span className="member-less">{L('收起', 'Close')} ▴</span>
      </summary>
      <section>
        {!inactive && <WorkLink member={m} onOpenCard={onOpenCard} onOpenMessage={onOpenMessage} />}
        {m.memberType === 'human' && (
          <>
            <p data-team-intro>
              {m.intro || L('\u9084\u6c92\u5beb\u4ecb\u7d39\u3002', 'No introduction yet.')}
              {!m.intro && onMention && (
                <>
                  {' '}
                  <button
                    type="button"
                    className="link"
                    data-team-mention={mTag}
                    onClick={() => onMention(mTag)}
                  >
                    {L('提醒他寫 ›', 'Remind them ›')}
                  </button>
                </>
              )}
            </p>
            <button
              type="button"
              className="link"
              data-intro-open={m.participantId}
              onClick={() => setShowIntro(true)}
            >
              {L('編輯介紹', 'Edit introduction')}
            </button>
            {showIntro && (
              <Modal
                title={m.name + '·' + L('\u6210\u54e1\u4ecb\u7d39', 'Member introduction')}
                onClose={() => setShowIntro(false)}
              >
                <PersonalIntroduction participantId={m.participantId} project={project} />
              </Modal>
            )}
          </>
        )}
        {ai && !inactive && (
          <>
            {m.aiState?.currentTask && (
              <p>{[m.aiState.currentTask.title, m.aiState.currentTask.stage].filter(Boolean).join(' · ')}</p>
            )}
            {todo.length > 0 ? (
              <div>
                <p>
                  {L(
                    `手上的待辦（AI 自己回報，${todo.length} 件）`,
                    `Its to-do list (reported by the AI, ${todo.length})`,
                  )}
                </p>
                {todo.map((b, idx) => (
                  <div key={idx}>{[b.cardId, b.title, b.trigger].filter(Boolean).join(' · ')}</div>
                ))}
                {m.aiState?.updatedAt && (
                  <small>
                    {L(`${agoText(m.aiState.updatedAt)}更新`, `Updated ${agoText(m.aiState.updatedAt)}`)}
                  </small>
                )}
              </div>
            ) : (
              <p>
                {L('手上的待辦：', 'Its to-do list: ')}
                {L('沒有', 'None')}
              </p>
            )}
            <ToolModel member={m} />
            <p>
              {L('連線：', 'Connection: ')}
              {connectionText}
            </p>
            {(!!m.forceStop?.state || canForceStop) && (
              <div className="fs-team">
                {m.forceStop?.state && (
                  <p>
                    <b>
                      {m.forceStop.state === 'stopping'
                        ? L('停止中…', 'Stopping…')
                        : m.forceStop.state === 'ignored'
                          ? L(
                              `已強制停止，但還在送心跳（已回停止 ${m.forceStop.beats ?? 0} 次）`,
                              `Force stopped, still sending heartbeats (replied stop ${m.forceStop.beats ?? 0} times)`,
                            )
                          : `${L('已強制停止', 'Force stopped')} ${m.forceStop.at ? mcTime(m.forceStop.at) : ''} ${m.forceStop.byName ?? ''}`.trim()}
                    </b>
                  </p>
                )}
                {canForceStop &&
                  (m.forceStop?.state === 'stopped' ? (
                    <button
                      type="button"
                      className="btn small"
                      data-fs-act="team-resume"
                      disabled={fsBusy}
                      onClick={() => void toggleForceStop('resume')}
                    >
                      {L('恢復', 'Resume')}
                    </button>
                  ) : !m.forceStop?.state && !m.stale ? (
                    <button
                      type="button"
                      className="btn small danger-outline"
                      data-fs-act="team-stop"
                      disabled={fsBusy}
                      onClick={() => void toggleForceStop('stop')}
                    >
                      {L('強制停止', 'Force stop')}
                    </button>
                  ) : null)}
              </div>
            )}
            {wakes > 0 && (
              <small>
                {L(`今天醒來 ${wakes} 次`, `Woke up ${wakes} times today`)}
                {lastWake ? L(`，最近一次 ${lastWake}`, `, last at ${lastWake}`) : ''}
                {wakes > 15 ? L(' ⚠ 今天醒來次數偏多', ' ⚠ Woke up more than usual today') : ''}
              </small>
            )}
            <p>
              {L('還沒看的訊息：', 'Unread messages: ')}
              {m.pendingCount ? (
                <>
                  {L(`${m.pendingCount} 則`, String(m.pendingCount))}
                  {m.oldestPendingAt
                    ? L(`，最早一則 ${agoText(m.oldestPendingAt)}`, `, oldest ${agoText(m.oldestPendingAt)}`)
                    : ''}
                </>
              ) : (
                L('沒有', 'None')
              )}
            </p>
            {expiry && (
              <p>
                {L('Token：', 'Token: ')}
                {L(`${expiry} 到期`, `Expires ${expiry}`)}
                {m.tokenExpiringSoon ? L('（快到期）', ' (expiring soon)') : ''}
              </p>
            )}
          </>
        )}
        {ai && m.ownerName && (
          <p>
            {L('所屬：', 'Owner: ')}
            {m.ownerName}
          </p>
        )}
        <div className="team-actions">
          {onMention && (
            <button
              type="button"
              className="btn small"
              data-team-mention={mTag}
              onClick={() => onMention(mTag)}
            >
              {L('@ 提及', '@ Mention')}
            </button>
          )}
          {onDm && (
            <button type="button" className="btn small" data-dm-open={m.participantId} onClick={onDm}>
              {L('私訊', 'Message')}
            </button>
          )}
          {ai && onOpenOwnedCards && (
            <button
              type="button"
              className="btn small"
              data-team-cards={m.participantId}
              onClick={() => onOpenOwnedCards(m.participantId)}
            >
              {L('它負責的卡', 'Its cards')}
            </button>
          )}
          {ai && canTiming && (
            <button
              type="button"
              className="btn small"
              data-team-timing={m.participantId}
              onClick={() => setShowTiming(true)}
            >
              {L('時間統計', 'Timing statistics')}
            </button>
          )}
        </div>
        {showTiming && (
          <Modal
            title={`${L('時間統計', 'Timing statistics')} · ${m.name}`}
            onClose={() => setShowTiming(false)}
          >
            <MemberTimingReport
              participantId={m.participantId}
              project={project}
              projects={timingProjects ?? [{ id: project, name: project }]}
              onOpenCard={id => {
                setShowTiming(false);
                onOpenCard?.(id);
              }}
            />
          </Modal>
        )}
      </section>
    </details>
  );
}
