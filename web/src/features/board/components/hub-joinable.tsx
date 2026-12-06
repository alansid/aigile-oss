// 還沒有任何專案：直接列出可以申請的專案
import type { CSSProperties } from 'react';
import { useParticipants } from '../../../shared/api/queries';
import { useStartProject } from '../../../shared/todo';
import { L, t } from '../../../shared/i18n';
import { firstChar } from '../../../shared/ui/avatar';
import { useJoinableForHub, type Joinable } from '../queries';
import type { BoardActions } from '../types';

export function HubJoinable({ actions }: { actions: BoardActions }) {
  const start = useStartProject();
  const list = useJoinableForHub().data;
  return (
    <section className="hub-empty hub-joinable" aria-label={t('可以申請的專案')}>
      <p>
        {t(
          '你還沒有加入任何專案。下面是開放申請的專案，送出申請後由 leader 或管理員核准；核准後這裡就會出現專案。',
        )}
      </p>
      {start.requestOnly && (
        <button
          type="button"
          className="link"
          data-my-project-requests
          onClick={() => actions.projectRequests()}
        >
          {L('我的建案申請', 'My project requests')}
        </button>
      )}
      {!list && <p className="muted small">{t('載入可以申請的專案…')}</p>}
      {list && !list.length && (
        <p className="muted small">{t('目前沒有開放申請的專案，請群組管理員把你加入專案。')}</p>
      )}
      {list?.map(p => (
        <Row key={p.id} project={p} onJoin={actions.joinList} />
      ))}
    </section>
  );
}

function Row({ project: p, onJoin }: { project: Joinable; onJoin: () => void }) {
  const people = useParticipants().data ?? [];
  const name = (id: string) => people.find(x => x.participantId === id)?.name ?? id;
  const approver = p.leaders?.length
    ? L('leader：', 'Lead: ') + p.leaders.map(name).join(L('、', ', '))
    : p.admin
      ? L('核准：', 'Lead: ') + name(p.admin)
      : '';
  const meta = [
    p.note,
    p.visibility === 'open' ? L('開放加入', 'Open to join') : approver,
    Number.isInteger(p.members) ? L(`${p.members} 人`, `${p.members} members`) : '',
  ].filter(Boolean);
  return (
    <div className="hub-join-row">
      <span
        className="pico"
        style={{ '--pc': '#0f766e', '--psz': '34px' } as CSSProperties}
        aria-hidden="true"
      >
        {firstChar(p.name)}
      </span>
      <div className="jl-main">
        <b>{p.name}</b>
        <div className="muted small">{meta.join(' · ')}</div>
      </div>
      {p.status === 'pending' ? (
        <span className="join-wait">
          <span className="pill-tag yellow">{t('審核中')}</span>
          <span className="muted small">{t('核准後會自動更新')}</span>
        </span>
      ) : (
        <button type="button" className="btn primary small" data-join-open={p.id} onClick={onJoin}>
          {p.visibility === 'open' ? L('加入', 'Join') : L('申請加入', 'Request to join')}
        </button>
      )}
    </div>
  );
}
