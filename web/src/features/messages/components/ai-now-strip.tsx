// 訊息頁上方的 AI 現況列（舊版 drawAiNow／aiNowOf）
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useParticipants, useProjects } from '../../../shared/api/queries';
import { L, t } from '../../../shared/i18n';
import { useTeamStatus } from '../../../shared/todo/queries';
import { Modal } from '../../../shared/ui/modal';
import { focusTeamMember } from '../../../shared/team/focus-member';
import { aiNow } from '../dm-logic';
import { useCardRefs } from './use-card-refs';

const KEY = 'aigile-ai-now';
const RANK = { work: 0, idle: 1, off: 2 };

export function AiNowStrip({ view }: { view: string }) {
  const [on, setOn] = useState(() => localStorage.getItem(KEY) !== '0');
  const [sheetOpen, setSheetOpen] = useState(false);
  const team = useTeamStatus().data;
  const people = useParticipants().data ?? [];
  const projects = useProjects().data?.items;
  const { byId, refsIn } = useCardRefs();
  const navigate = useNavigate();
  if (view === 'hub') return null;
  const inProject = projects?.some(p => p.id === view);
  const list = (team?.members ?? [])
    .filter(
      m =>
        m.memberType === 'ai' &&
        (!inProject || people.find(p => p.participantId === m.participantId)?.projects?.includes(view)),
    )
    .map(m => {
      const now = aiNow(m, m.participantId, view, byId, refsIn, Date.parse(team?.now ?? ''));
      const text =
        now.kind === 'work'
          ? L(`在做${now.cardId ? ' ' + now.cardId : ''}`, `Working on${now.cardId ? ' ' + now.cardId : ''}`)
          : now.kind === 'idle'
            ? L('待命', 'Standing by')
            : m.tokenExpired
              ? t('Token 已過期')
              : !m.lastSeenAt
                ? t('還沒接入')
                : L('離線', 'Offline');
      return { id: m.participantId, name: m.name, kind: now.kind, text };
    })
    .sort((a, b) => RANK[a.kind] - RANK[b.kind] || a.name.localeCompare(b.name, 'zh-Hant'));
  if (!list.length) return null;
  function toTeam(id?: string) {
    setSheetOpen(false);
    void navigate(window.location.pathname.replace(/messages\/?$/, 'team'));
    if (id) focusTeamMember(id);
  }
  const rows = list.map(x => (
    <button
      key={x.id}
      type="button"
      className={`an-ai ${x.kind}`}
      data-ainow={x.id}
      aria-label={L(`${x.name} ${x.text}，看團隊狀態`, `${x.name} ${x.text}, view team status`)}
      onClick={() => toTeam(x.id)}
    >
      <span className="an-dot" aria-hidden="true" />
      <span className="an-name">{x.name}</span> <span className="an-st">{x.text}</span>
    </button>
  ));
  const working = list.filter(row => row.kind === 'work').length;
  return (
    <div id="ai-now" className="ai-now">
      <div className="an-strip" aria-label={t('AI 現況')}>
        <label className="chk f-ainow">
          <input
            type="checkbox"
            id="f-ainow"
            checked={on}
            onChange={e => {
              setOn(e.target.checked);
              localStorage.setItem(KEY, e.target.checked ? '1' : '0');
            }}
          />{' '}
          {L('AI 現況', 'AI activity')}
        </label>
        {on && (
          <>
            {rows}
            <button type="button" className="link small an-team" data-ainow-team onClick={() => toTeam()}>
              {L('團隊狀態 ›', 'Team status ›')}
            </button>
          </>
        )}
      </div>
      {on && (
        <button type="button" className="an-chip" data-ainow-sheet onClick={() => setSheetOpen(true)}>
          <span className={`an-dot ${working ? 'work' : 'idle'}`} aria-hidden="true" />
          {working
            ? L(`${working} 隻 AI 在做事`, `${working} AIs working`)
            : L('AI 都沒在做事', 'No AIs working')}
          <span aria-hidden="true">›</span>
        </button>
      )}
      {sheetOpen && (
        <Modal title={t('AI 現況')} onClose={() => setSheetOpen(false)}>
          <div className="an-sheet">{rows}</div>
        </Modal>
      )}
    </div>
  );
}
