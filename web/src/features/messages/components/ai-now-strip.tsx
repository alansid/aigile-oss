// 訊息頁上方的 AI 現況列（精簡單排：只列在線工作中，其餘收進 ＋N）
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useParticipants, useProjects } from '../../../shared/api/queries';
import { L, t } from '../../../shared/i18n';
import { useTeamStatus } from '../../../shared/todo/queries';
import { Modal } from '../../../shared/ui/modal';
import { focusTeamMember } from '../../../shared/team/focus-member';
import { aiNow } from '../dm-logic';
import { useCardRefs } from './use-card-refs';

const RANK = { work: 0, idle: 1, off: 2 };
const MAX_INLINE_AI = 5;

export function AiNowStrip({ view, on }: { view: string; on: boolean }) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const team = useTeamStatus().data;
  const people = useParticipants().data ?? [];
  const projects = useProjects().data?.items;
  const { byId, refsIn } = useCardRefs();
  const navigate = useNavigate();
  if (!on || view === 'hub') return null;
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
      return { id: m.participantId, name: m.name, kind: now.kind, cardId: now.cardId ?? '', text };
    })
    .sort((a, b) => RANK[a.kind] - RANK[b.kind] || a.name.localeCompare(b.name, 'zh-Hant'));
  if (!list.length) return null;
  function toTeam(id?: string) {
    setSheetOpen(false);
    void navigate(window.location.pathname.replace(/messages\/?$/, 'team'));
    if (id) focusTeamMember(id);
  }
  const activeWork = list.filter(x => x.kind === 'work');
  const shown = activeWork.slice(0, MAX_INLINE_AI);
  const hiddenCount = list.length - shown.length;

  const compactRows = shown.map(x => (
    <button
      key={x.id}
      type="button"
      className={`an-ai ${x.kind}`}
      data-ainow={x.id}
      aria-label={L(`${x.name} ${x.text}，看團隊狀態`, `${x.name} ${x.text}, view team status`)}
      onClick={() => toTeam(x.id)}
    >
      <span className="an-dot" aria-hidden="true" />
      <span className="an-name">{x.name}</span>
      <span className="an-card">{x.cardId || L('處理中', 'Working')}</span>
    </button>
  ));

  const sheetRows = list.map(x => (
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

  const working = activeWork.length;
  return (
    <div id="ai-now" className="ai-now">
      <div className="an-strip" aria-label={t('AI 現況')}>
        <b className="an-lab">AI</b>
        {compactRows}
        {hiddenCount > 0 && (
          <button
            type="button"
            className="an-more"
            data-ainow-more
            aria-label={L(`還有 ${hiddenCount} 隻 AI，展開全部`, `${hiddenCount} more AIs, view all`)}
            onClick={() => setSheetOpen(true)}
          >
            {L(`＋${hiddenCount}`, `+${hiddenCount}`)}
          </button>
        )}
        <button type="button" className="link small an-team" data-ainow-team onClick={() => toTeam()}>
          {L('團隊狀態 ›', 'Team status ›')}
        </button>
      </div>
      <button type="button" className="an-chip" data-ainow-sheet onClick={() => setSheetOpen(true)}>
        <span className={`an-dot ${working ? 'work' : 'idle'}`} aria-hidden="true" />
        {working
          ? L(`${working} 隻 AI 在做事`, `${working} AIs working`)
          : L('AI 都沒在做事', 'No AIs working')}
        <span aria-hidden="true">›</span>
      </button>
      {sheetOpen && (
        <Modal title={t('AI 現況')} onClose={() => setSheetOpen(false)}>
          <div className="an-sheet">{sheetRows}</div>
        </Modal>
      )}
    </div>
  );
}
