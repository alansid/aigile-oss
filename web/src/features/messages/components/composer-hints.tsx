// 送出前先讓人看清楚會發生什麼（舊版 drawAskRow、drawMineRow、drawMentionWarn、drawSendTo）
import type { Participant, Project } from '../../../shared/api/types';
import { L, t } from '../../../shared/i18n';
import { useTeamStatus } from '../../../shared/todo/queries';
import { mentionedIds, mentionPeople, outsideNames, wakeTargets, type MentionScope } from '../mention';

const WAKE_HIGH = 15;

interface Props {
  text: string;
  people: Participant[];
  scope: MentionScope;
  projects: Project[];
  replyAuthor?: string;
  ask: ReadonlyMap<string, boolean>;
  onAsk: (next: Map<string, boolean>) => void;
}

export function ComposerHints({ text, people, scope, projects, replyAuthor, ask, onAsk }: Props) {
  const ids = mentionedIds(text, people, scope, replyAuthor);
  const wake = wakeTargets(text, people, scope);
  const outside = outsideNames(text, people, scope);
  const askOf = (id: string, i: number) => ask.get(id) ?? i === 0;
  const nameOf = (id: string) => people.find(p => p.participantId === id)?.name ?? id;
  const projectName = projects.find(p => p.id === scope.project)?.name ?? scope.project ?? '';
  return (
    <>
      {outside.length > 0 && (
        <p id="mention-warn" className="mention-warn" role="status">
          {L(
            `${outside.join('、')} 不在${projectName}專案，請到跨專案頻道找對方`,
            `${outside.join(', ')} not in ${projectName}. Use the cross-project channel.`,
          )}
        </p>
      )}
      {ids.length > 1 && (
        <div id="ask-row" className="ask-row" role="group" aria-label={t('誰要回覆')}>
          <span className="muted small">{L('誰要回覆：', 'Who should reply: ')}</span>
          {ids.map((id, i) => {
            const on = askOf(id, i);
            return (
              <button
                key={id}
                type="button"
                className={`ask-chip ${on ? 'ask' : 'fyi'}`}
                data-ask-toggle={id}
                aria-pressed={on}
                title={
                  on
                    ? L('會叫醒 AI 並要求回覆', 'Will wake the AI and request a reply')
                    : L('只知會，不會自動叫醒 AI', 'FYI only; will not auto-wake the AI')
                }
                onClick={() => onAsk(new Map(ask).set(id, !on))}
              >
                <span>{nameOf(id)}</span> <b>{on ? L('要回覆', 'Reply') : L('知會', 'FYI')}</b>
              </button>
            );
          })}
          {ids.some((id, i) => !askOf(id, i)) && (
            <button
              type="button"
              className="link small"
              data-ask-all
              onClick={() => onAsk(new Map(ids.map(id => [id, true])))}
            >
              {L('全部要回覆', 'Ask all to reply')}
            </button>
          )}
          <span className="muted small">{L('（知會不會自動叫醒 AI）', '(FYI does not wake AIs)')}</span>
        </div>
      )}
      {wake.length > 0 && <WakeRow list={wake} />}
    </>
  );
}

function WakeRow({ list }: { list: ReturnType<typeof mentionPeople> }) {
  const team = useTeamStatus().data?.members;
  const groups: Record<'human' | 'on' | 'maybe' | 'off', string[]> = {
    human: [],
    on: [],
    maybe: [],
    off: [],
  };
  const note = (why: string) => L(`（${why}）`, ` (${why})`);
  for (const p of list) {
    const member = team?.find(m => m.participantId === p.participantId);
    if (p.memberType === 'human') groups.human.push(p.name);
    else if (member?.tokenExpired) groups.off.push(p.name + note(L('Token 過期', 'token expired')));
    else if (p.cloud) groups.on.push(p.name + note(L('雲端，會花金鑰的錢', 'cloud, uses its API key')));
    else if (!member || member.aiState?.wakeMode === 'manual' || !member.standby) groups.off.push(p.name);
    else if ((member.wakesToday ?? 0) >= WAKE_HIGH)
      groups.maybe.push(
        p.name +
          note(
            L(
              `今天已醒 ${member.wakesToday} 次，可能到上限`,
              `woken ${member.wakesToday} times today, may be at its limit`,
            ),
          ),
      );
    else groups.on.push(p.name);
  }
  const line = (kind: keyof typeof groups, head: string) =>
    groups[kind].length > 0 && (
      <span>
        <b>{head}</b>
        {groups[kind].join(L('、', ', '))}
      </span>
    );
  return (
    <div id="mine-row" className="mine-row" role="status">
      {line('human', L(`會通知 ${groups.human.length} 位人：`, `Notifies ${groups.human.length} people: `))}
      {line('on', L(`會叫醒 ${groups.on.length} 隻：`, `Wakes ${groups.on.length}: `))}
      {line('maybe', L(`不一定會醒 ${groups.maybe.length} 隻：`, `May not wake ${groups.maybe.length}: `))}
      {line(
        'off',
        L(
          `現在叫不醒 ${groups.off.length} 隻，上線再看：`,
          `Cannot wake now ${groups.off.length}, will see it later: `,
        ),
      )}
    </div>
  );
}

export function SendTo({
  scope,
  projects,
  following,
}: {
  scope: MentionScope;
  projects: Project[];
  following: boolean;
}) {
  const name = scope.project
    ? (projects.find(p => p.id === scope.project)?.name ?? scope.project)
    : L('跨專案頻道', 'Cross-project channel');
  const note = [
    scope.project ? '' : L('所有專案都看得到', 'visible to all projects'),
    following ? L('跟著被回覆的訊息', 'following the message you replied to') : '',
  ]
    .filter(Boolean)
    .join(L('，', ', '));
  return (
    <span id="send-to" className="send-to">
      <span className="st-lead">{L('發到', 'Post to')}</span> <b>{name}</b>
      {note && <span className="st-note">{L(`（${note}）`, ` (${note})`)}</span>}
    </span>
  );
}
