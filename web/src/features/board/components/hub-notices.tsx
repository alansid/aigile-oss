// 首頁最上面的提示：新手上路、AI 還沒接入、要重設登入、接下來可以做的事
import { useState } from 'react';
import type { Me, Participant } from '../../../shared/api/types';
import { store } from '../../../shared/auth/store';
import { L, t } from '../../../shared/i18n';
import { setHubView, type Todo } from '../../../shared/todo';
import { groupName } from '../../../shared/ui/group-name';
import { useOnboard } from '../queries';
import type { BoardActions } from '../types';

export function HubNotices({ me, todo, people, isAdmin, actions }: Props) {
  const relogin = people.filter(p => p.needsLogin);
  const fresh = (todo.input.team?.members ?? []).filter(
    m =>
      m.memberType === 'ai' && m.ownerParticipantId === me.participantId && !m.lastSeenAt && !m.tokenExpired,
  );
  const names = relogin.map(p => p.name).join('、');
  const ais = fresh.map(m => m.name).join('」「');
  return (
    <>
      <Onboarding me={me} open={todo.counts.hub ?? 0} actions={actions} />
      {relogin.length > 0 && (
        <div className="hub-newai" role="status">
          <span>{t(`🔑 ${names} 的登入不在備份裡，要重設登入才進得來。`)}</span>
          <button
            type="button"
            className="link small"
            data-adm="accounts"
            onClick={() => actions.goAdmin('accounts')}
          >
            {t('到管理員設定重設登入 ›')}
          </button>
        </div>
      )}
      {fresh.length > 0 && (
        <div className="hub-newai" role="status">
          <span>{t(`🤖 你的 AI「${ais}」還沒接入：把接入設定貼給它，它才會開始工作。`)}</span>
          <button type="button" className="link small" data-go-myai="" onClick={actions.goMyAi}>
            {t('到我的 AI 複製接入設定 ›')}
          </button>
        </div>
      )}
      {isAdmin && <NextSteps meId={me.participantId} actions={actions} />}
    </>
  );
}
interface Props {
  me: Me;
  todo: Todo;
  people: Participant[];
  isAdmin: boolean;
  actions: BoardActions;
}

function Onboarding({ me, open, actions }: { me: Me; open: number; actions: BoardActions }) {
  const { onboard, save } = useOnboard(me);
  if (!onboard?.show) return null;
  const s = onboard.steps ?? {};
  const todoDesc = s.todo
    ? t('已經回過了。')
    : open
      ? t(`你現在有 ${open} 件。`)
      : t('等第一件「要你處理」來了再回。');
  const items = [
    {
      key: 'ai' as const,
      title: t('讓你的 AI 加入'),
      desc: s.ai ? t('你的 AI 已經簽到過。') : t('在「我的 AI」建一隻，把接入設定貼給它（說明第 1 章）。'),
      act: !s.ai && (
        <>
          <button type="button" className="btn small" data-ob-ai="" onClick={actions.goMyAi}>
            {t('到我的 AI ›')}
          </button>
          <button
            type="button"
            className="link small ob-tour"
            data-tour-start={1}
            onClick={e =>
              window.dispatchEvent(
                new CustomEvent('aigile:start-tour', { detail: { ch: 1, el: e.currentTarget } }),
              )
            }
          >
            {t('帶我走')}
          </button>
        </>
      ),
    },
    {
      key: 'walk' as const,
      title: t('跟著走一遍'),
      desc: t('說明第 2 章：一張卡從交辦到驗收怎麼走，約 3 分鐘。'),
      act: !s.walk && (
        <>
          <a className="btn small" href="/help/2">
            {t('開始 ›')}
          </a>
          <button
            type="button"
            className="link small ob-tour"
            data-tour-start={2}
            onClick={e =>
              window.dispatchEvent(
                new CustomEvent('aigile:start-tour', { detail: { ch: 2, el: e.currentTarget } }),
              )
            }
          >
            {t('帶我走')}
          </button>
        </>
      ),
    },
    {
      key: 'todo' as const,
      title: t('回覆第一件「要你處理」'),
      desc: todoDesc,
      act: !s.todo && !!open && (
        <button
          type="button"
          className="btn small"
          data-hub-todo-open=""
          onClick={() => setHubView({ tab: 'needs' })}
        >
          {t('去處理 ›')}
        </button>
      ),
    },
  ];
  const done = items.filter(x => s[x.key]).length;
  const collapsed = !!onboard.collapsed;
  return (
    <section className={collapsed ? 'ob collapsed' : 'ob'} aria-label={t('新手上路')}>
      <div className="ob-head">
        <button
          type="button"
          className="ob-toggle"
          data-ob-toggle=""
          aria-expanded={!collapsed}
          onClick={() => save({ collapsed: !collapsed })}
        >
          <span className="ob-chev" aria-hidden="true">
            ▾
          </span>
          <span className="ob-title">{t('新手上路')}</span>
          <span className="ob-prog">{L(`${done}/${items.length} 完成`, `${done}/${items.length} done`)}</span>
          <span className="ob-bar" aria-hidden="true">
            <i style={{ width: `${Math.round((done / items.length) * 100)}%` }} />
          </span>
          <span className="sr-only">{collapsed ? t('展開') : t('收合')}</span>
        </button>
        <button
          type="button"
          className="link small ob-skip"
          data-ob-dismiss=""
          onClick={() => save({ dismissed: true })}
        >
          {t('不用了')}
        </button>
      </div>
      {!collapsed && (
        <>
          <ol className="ob-list">
            {items.map(x => (
              <li key={x.key} className={s[x.key] ? 'ob-item done' : 'ob-item'} data-ob-step={x.key}>
                <span className="ob-check" aria-hidden="true">
                  {s[x.key] ? '✓' : ''}
                </span>
                <span className="ob-txt">
                  <span className="ob-t">
                    <b>{x.title}</b>
                    {x.key === 'ai' && <span className="ob-opt">{t('要帶 AI 才需要')}</span>}
                  </span>
                  <span className="sr-only">{s[x.key] ? t('（已完成）') : t('（還沒完成）')}</span>
                  <span className="muted small">{x.desc}</span>
                </span>
                {x.act}
              </li>
            ))}
          </ol>
          <p className="ob-foot muted small">
            <span className="ob-desk">{t('做完會自動收起；之後隨時從右上角「？ 說明」再打開。')}</span>
            <span className="ob-mob">{t('做完會自動收起；之後隨時從「選單 › 說明與教學」再打開。')}</span>
          </p>
        </>
      )}
    </section>
  );
}

/** 第一次設定引導按「全部略過」之後的提示，按「知道了」收起 */
function NextSteps({ meId, actions }: { meId: string; actions: BoardActions }) {
  const key = 'aigile-next-steps:' + meId;
  const [show, setShow] = useState(() => store.get(key) === '1');
  if (!show) return null;
  const close = () => {
    store.del(key);
    setShow(false);
  };
  const wizard = () => {
    close();
    actions.setupWizard();
  };
  return (
    <section className="hub-next" aria-label={t('接下來可以做的事')}>
      <b>{t('接下來可以做的事')}</b>
      <p className="muted small">
        {groupName === 'Aigile-Switch'
          ? t('群組名稱還是預設的，可以先改掉；再建專案、邀請成員，或從舊站匯入備份。')
          : t('可以建專案、邀請成員，或從舊站匯入備份。')}
      </p>
      <div className="hn-acts">
        <button type="button" className="btn small primary" data-next="wizard" onClick={wizard}>
          {t('重新打開設定引導')}
        </button>
        <button
          type="button"
          className="btn small"
          data-next="projects"
          onClick={() => actions.goAdmin('group')}
        >
          {t('群組名稱與專案')}
        </button>
        <button
          type="button"
          className="btn small"
          data-next="invites"
          onClick={() => actions.goAdmin('invites')}
        >
          {t('邀請成員')}
        </button>
        <button
          type="button"
          className="btn small"
          data-next="system"
          onClick={() => actions.goAdmin('system')}
        >
          {t('匯入備份')}
        </button>
        <span className="grow" />
        <button type="button" className="link small" data-next="close" onClick={close}>
          {t('知道了')}
        </button>
      </div>
    </section>
  );
}
