// 「程式變更」視窗上方：這一輪是不是審查通過的版本、審查意見、測試、送審說明（照舊版）
import { L } from '../../../shared/i18n';
import { shortSha, shortTime } from '../logic';
import type { ReviewHistoryEntry, ReviewPerson } from '../types';
import { RvWho } from './card-review-section';

interface Entry {
  roundId: string;
  version: string;
  note?: string;
  at?: string;
  by?: ReviewPerson | { name?: string };
  roundState?: string;
  approvedBeforeVoid?: boolean;
  tests?: Array<{ name: string; passed: boolean }>;
}
const roundName = (n: number) => L(`第 ${n} 輪送審`, `Review round ${n}`);
const VOTE: Record<string, [string, string]> = {
  pass: ['通過', 'Approved'],
  changes: ['要改', 'Changes requested'],
  void: ['版本變了，通過作廢', 'Version changed, approval void'],
};

export function ChangeReviewInfo({
  entry,
  rounds,
  history,
  manifestVersion,
  base,
  onPick,
}: {
  entry: Entry;
  rounds: ReviewHistoryEntry[];
  history: ReviewHistoryEntry[];
  manifestVersion?: string;
  base?: string;
  onPick: (roundId: string) => void;
}) {
  const votes = history.filter(e => e.roundId === entry.roundId && (e.ev === 'pass' || e.ev === 'changes'));
  const index = rounds.findIndex(r => r.roundId === entry.roundId);
  const n = index + 1;
  const previousIndex = rounds
    .slice(0, index)
    .map((r, i) => ({ r, i }))
    .reverse()
    .find(x => x.r.roundState === 'passed');
  const verified =
    manifestVersion === entry.version && (entry.roundState === 'passed' || !!entry.approvedBeforeVoid);
  const last = votes[0];
  const tone = verified ? 'ok' : previousIndex ? 'warn' : 'neutral';
  const checks = entry.tests ?? [];
  const failed = checks.filter(c => !c.passed);
  const sha = shortSha(entry.version);
  const by = (entry.by as { name?: string } | undefined)?.name || '';
  return (
    <>
      <div className={`change-banner ${tone}`} data-testid="change-review-banner">
        {verified
          ? `${L('✓ 這份就是審查通過的版本', '✓ This is the reviewed version')} · ${roundName(n)} · ${sha} · ${last?.by?.name || ''} ${last ? shortTime(last.at) : ''}`
          : `${roundName(n)} · ${sha} · ${entry.roundState === 'changes' ? L('要修改', 'Changes requested') : L('尚未通過審查', 'Awaiting approval')}`}
        {!verified && previousIndex && (
          <>
            {' '}
            <button type="button" onClick={() => onPick(previousIndex.r.roundId!)}>
              {L('查看', 'View')} {roundName(previousIndex.i + 1)} {L('（審查通過的）', '(reviewed)')}
            </button>
          </>
        )}
      </div>
      <section className="cc-review">
        <b>{L('審查意見', 'Review comments')}</b>{' '}
        {votes.length ? (
          votes.map((v, i) => (
            <div key={i}>
              {v.by && <RvWho person={v.by} />}{' '}
              <b className="cc-vote">{L(...(VOTE[v.ev] ?? [v.ev, v.ev]))}</b> {shortTime(v.at)} ·{' '}
              {roundName(n)}
              <p data-nt="">{v.comment || ''}</p>
            </div>
          ))
        ) : (
          <span>{L('還沒有審查意見', 'No review comments yet')}</span>
        )}
        {checks.length > 0 && (
          <details>
            <summary>
              {failed.length
                ? `✗ ${failed.length}${L(' 項測試失敗', ' tests failed')}`
                : `✓ ${checks.length}${L(' 項測試全過', ' tests passed')}`}{' '}
              ·{' '}
              {checks
                .slice(0, 3)
                .map(c => c.name)
                .join(' · ')}{' '}
              · {L('全部 ▾', 'All ▾')}
            </summary>
            {[...failed, ...checks.filter(c => c.passed)].map((c, i) => (
              <p key={i}>
                {c.passed ? '✓' : '✗'} {c.name}
              </p>
            ))}
          </details>
        )}
        {entry.note && (
          <details>
            <summary>{L('送審說明', 'Submission notes')}</summary>
            <p data-nt="">{entry.note}</p>
          </details>
        )}
        <small>
          {L('送審', 'Submitted by')} · {by} · {entry.at ? shortTime(entry.at) : ''} ·{' '}
          {base ? `${shortSha(base)} → ` : ''}
          {sha}
        </small>
      </section>
    </>
  );
}
