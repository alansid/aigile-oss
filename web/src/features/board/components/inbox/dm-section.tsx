// 私訊與平台通知：同一位連發的合併成一列
import { requestDm } from '../../../../shared/dm-request';
import { L, t } from '../../../../shared/i18n';
import { dmGist, dmGroups, oneLine, type Notice } from '../../../../shared/todo';
import { agoText } from '../../format';
import type { InboxWrites } from '../../inbox-queries';
import { Section } from './section';
import type { InboxActions } from '../../inbox-types';

const gist = (n: Notice) =>
  oneLine(
    n.sender.system
      ? dmGist(n.preview ?? '', true, t)
      : String(n.preview).replace(/^\[頭像提案 [^\]]+\]\s*/, t('頭像提案：')),
    80,
  );

export function DmSection({ items, writes, actions }: Props) {
  const groups = dmGroups(items, t);
  if (!groups.length) return null;
  return (
    <Section title={t('私訊')} count={groups.length} countClass="ora" hint={t('只有你看得到')}>
      {groups.map(({ list, last: n }) => {
        const ids = list.map(x => x.notificationId);
        const many = list.length > 1;
        return (
          <div
            key={n.notificationId}
            className="sugg-row dm-note"
            id={`fyi-${n.notificationId}`}
            data-fyi={ids.join(' ')}
          >
            <div className="sugg-main">
              <b>
                {n.sender.system ? t('平台通知') : t(`${n.sender.name} 回你了`)}
                {many && (
                  <>
                    {' '}
                    <span className="pill-tag">{t(`${list.length} 則`)}</span>
                  </>
                )}
              </b>
              <span className="muted small">
                {gist(n)} · {many ? L('最後一則 ', 'latest ') : ''}
                {agoText(n.createdAt)}
              </span>
            </div>
            <div className="sugg-actions">
              <button
                type="button"
                className="btn small primary"
                data-dm-open={n.sender.participantId}
                data-dm-pj={n.project || ''}
                onClick={() =>
                  n.sender.system
                    ? actions.goMessages(n.project)
                    : requestDm({ aiId: n.sender.participantId, project: n.project })
                }
              >
                {t('打開私訊')}
              </button>
              <button
                type="button"
                className="btn small"
                data-dm-read={ids.join(' ')}
                title={t('不打開對話，直接從這裡清掉')}
                onClick={() => void writes.ackNotes(ids, t('已標為已讀'))}
              >
                {many ? t(`全部已讀（${list.length}）`) : t('已讀')}
              </button>
            </div>
          </div>
        );
      })}
    </Section>
  );
}
interface Props {
  items: Notice[];
  writes: InboxWrites;
  actions: InboxActions;
}
