// 審查設定「現在符合的審查者」（舊版 whoCanData）：AI · 工具 · 模型標籤；不同模型／不同家時選一位 AI 當作者試算
import { useState } from 'react';
import { L, t } from '../../../shared/i18n';
import { Select } from '../../../shared/ui/select';

export interface RvPerson {
  participantId: string;
  name: string;
  kind: string;
  tool?: string | null;
  model?: string | null;
}

const RV_TOOL: Record<string, string> = {
  claude: 'Claude',
  codex: 'Codex',
  copilot: 'Copilot',
  antigravity: 'Antigravity',
};

export const toolName = (tool?: string | null) => (tool ? (RV_TOOL[tool] ?? tool) : t('工具不明'));
const tagText = (p: RvPerson) =>
  p.kind === 'ai' ? `AI · ${toolName(p.tool)} · ${p.model || t('模型不明')}` : t('人');

function Who({ person }: { person: RvPerson }) {
  const tone = person.kind !== 'ai' ? 'human' : person.tool && person.model ? 'ai' : 'unk';
  return (
    <>
      {person.name} <span className={`rv-tag ${tone}`}>{tagText(person)}</span>
    </>
  );
}

/** 跟伺服器 whyNot 同一套：人一律可以；不明的當作不一樣 */
function whyNot(differ: string, author: RvPerson, p: RvPerson): string {
  if (differ === 'any' || p.kind !== 'ai' || author.kind !== 'ai') return '';
  if (differ === 'vendor' && p.tool && p.tool === author.tool) return '同一家';
  if (p.model && author.model && p.model.trim().toLowerCase() === author.model.trim().toLowerCase())
    return '同一個模型';
  return '';
}

export function EligibleFold({
  differ,
  eligible,
  ais,
}: {
  differ: string;
  eligible: RvPerson[];
  ais: RvPerson[];
}) {
  const [picked, setPicked] = useState('');
  const author = ais.find(a => a.participantId === picked) ?? ais.find(a => a.model) ?? ais[0];
  const compare = differ !== 'any' && !!author;
  const rows = compare
    ? eligible
        .filter(p => p.participantId !== author.participantId)
        .map(p => ({
          p,
          why: whyNot(differ, author, p),
          unknown: p.kind === 'ai' && (!p.model || (differ === 'vendor' && !p.tool)),
        }))
    : [];
  const no = rows.filter(r => r.why).length;
  return (
    <details className="ui-fold rv-fold" data-rv-eligible-fold>
      <summary>
        <span>{t('現在符合的審查者')}</span>
        <span className="muted small">
          {compare ? t(`${rows.length - no} 位可以審 · ${no} 位不行`) : t(`${eligible.length} 位可以審`)}
        </span>
      </summary>
      <div className="rv-fold-body">
        {!compare ? (
          <div className="rv-chips">
            {eligible.map(p => (
              <span key={p.participantId} className="rv-chip">
                <Who person={p} />
              </span>
            ))}
            {!eligible.length && <span className="muted small">{t('沒有符合的人或 AI')}</span>}
          </div>
        ) : (
          <>
            <div className="rv-author">
              {t('作者')}
              <Select
                label={t('作者')}
                testId="rv-author"
                value={author.participantId}
                onChange={setPicked}
                options={ais.map(a => ({
                  value: a.participantId,
                  label: `${a.name} · ${tagText(a)}`,
                  keep: true,
                }))}
              />
            </div>
            <ul className="rv-cands">
              {rows.map(({ p, why, unknown }) => (
                <li key={p.participantId} className={why ? 'rv-no' : 'rv-yes'}>
                  <span aria-hidden="true">{why ? '⛔' : '✅'}</span>{' '}
                  {why ? (
                    <s>
                      <Who person={p} />
                    </s>
                  ) : (
                    <Who person={p} />
                  )}{' '}
                  <span className="muted small">
                    {why
                      ? t(why)
                      : p.kind !== 'ai'
                        ? t('人一律可以')
                        : unknown
                          ? t('模型不明，當作不一樣')
                          : L('可以', 'OK')}
                  </span>
                </li>
              ))}
              {!rows.length && <li className="muted small">{t('沒有符合的人或 AI')}</li>}
            </ul>
          </>
        )}
      </div>
    </details>
  );
}
