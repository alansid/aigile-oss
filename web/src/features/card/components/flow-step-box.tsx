// 卡片流程單一步驟操作框：顯示輪到誰、版本 SHA（可複製）、看程式比較、檢查狀態與主次要操作鈕
import { useState, type FormEvent } from 'react';
import { L, t } from '../../../shared/i18n';
import { copyText } from '../../../shared/ui/copy';
import { Menu, MenuItem } from '../../../shared/ui/menu';
import { Modal } from '../../../shared/ui/modal';
import { toast } from '../../../shared/ui/toast';
import {
  isShaDiffOnlyCheck,
  matchStepUpload,
  resolveStepSha,
  resolveStepTurn,
  stepApprovalMeta,
  type StepTurnInfo,
  type StepTurnParticipant,
} from '../flow-step-meta';
import { shortSha, shortTime } from '../logic';
import { useCardAction } from '../queries';
import type { CardDetail, FlowCondition, FlowStep } from '../types';
import { CardFlowQa, pendingAction } from './card-flow-qa';
import { FlowCondActions, condStateText, condTypeText } from './flow-cond-actions';
import { FlowReportFiles } from './flow-report-files';

export interface ReportTarget {
  stepId: string;
  conditionId: string;
  key: string;
  itemType?: string;
  label: string;
}

function turnBadge(turn: StepTurnInfo): {
  badge: string;
  badgeTone: 'mine' | 'waiting' | 'ai' | 'approved' | 'default';
} {
  switch (turn.kind) {
    case 'done-approved':
      return {
        badge: turn.who ? L(`✓ ${turn.who} 已同意`, `✓ ${turn.who} agreed`) : L('✓ 已同意', '✓ Approved'),
        badgeTone: 'approved',
      };
    case 'done':
      return { badge: L('已完成', 'Done'), badgeTone: 'approved' };
    case 'decision-mine':
      return { badge: L('等你選', 'Choose one'), badgeTone: 'mine' };
    case 'decision-other':
      return {
        badge:
          turn.canProxy || !turn.who
            ? L('等人選', 'Waiting for a choice')
            : L(`等 ${turn.who} 選`, `Waiting for ${turn.who}`),
        badgeTone: 'waiting',
      };
    case 'approve-mine':
      return { badge: L('等你同意', 'Waiting for you'), badgeTone: 'mine' };
    case 'approve-other':
      return {
        badge:
          turn.canProxy || !turn.who
            ? L('等人同意', 'Waiting for sign-off')
            : L(`等 ${turn.who} 同意`, `Waiting for ${turn.who} to agree`),
        badgeTone: 'waiting',
      };
    case 'action-confirm':
      return {
        badge: turn.mine
          ? L('等你確認', 'Waiting for your confirmation')
          : turn.who
            ? L(`等 ${turn.who} 確認`, `Waiting for ${turn.who}`)
            : L('等人確認', 'Waiting for confirmation'),
        badgeTone: turn.mine ? 'mine' : 'waiting',
      };
    case 'action-answer':
      return {
        badge: turn.mine
          ? L('等你回答', 'Waiting for your answer')
          : turn.who
            ? L(`等 ${turn.who} 回答`, `Waiting for ${turn.who}`)
            : L('等人回答', 'Waiting for an answer'),
        badgeTone: turn.mine ? 'mine' : 'waiting',
      };
    case 'judge':
      return { badge: L('等你判定', 'Needs your call'), badgeTone: 'mine' };
    case 'give':
      return { badge: L('輪到你交東西', 'Your turn to hand in'), badgeTone: 'mine' };
    case 'ai-working':
      return { badge: L('AI 處理中', 'AI working'), badgeTone: 'ai' };
    case 'active-mine':
      return { badge: L('輪到你', 'Your turn'), badgeTone: 'mine' };
    case 'review-other':
      return { badge: L('審查中', 'In review'), badgeTone: 'waiting' };
    case 'active-other':
      return {
        badge:
          turn.canProxy || !turn.who
            ? L('等人處理', 'Waiting for others')
            : L(`等 ${turn.who}`, `Waiting for ${turn.who}`),
        badgeTone: 'waiting',
      };
  }
}

function formatTurnNames(names: string): string {
  return names
    .split('、')
    .map(n => n.trim())
    .filter(Boolean)
    .map(n => (n.startsWith('@') ? n : `@${n}`))
    .join('、');
}

export function FlowStepBox({
  card,
  step,
  allSteps,
  meId,
  participants = [],
  canEdit,
  onOpenChanges,
  onPickParent,
  onAskStep,
  onAssignStep,
  onReportTarget,
  onRunStep,
}: {
  card: CardDetail;
  step: FlowStep;
  allSteps: FlowStep[];
  meId: string;
  participants?: StepTurnParticipant[];
  canEdit: boolean;
  onOpenChanges?: (roundId?: string) => void;
  onPickParent?: () => void;
  onAskStep: (target: { id: string; name: string }) => void;
  onAssignStep: (target: { id: string; name: string }) => void;
  onReportTarget: (target: ReportTarget) => void;
  onRunStep: (stepId: string, path: string, body?: Record<string, unknown>, okMsg?: string) => Promise<void>;
}) {
  const action = useCardAction();
  const [copiedSha, setCopiedSha] = useState(false);
  const [diffOpened, setDiffOpened] = useState(false);
  const [judgeAsk, setJudgeAsk] = useState<{
    condId: string;
    result: 'pass' | 'fail';
    title: string;
    ok: string;
    done: string;
    managerOverride?: boolean;
  } | null>(null);
  const [judgeReason, setJudgeReason] = useState('');

  const meta = stepApprovalMeta(step);
  const turn = resolveStepTurn(step, meId, participants, meta);
  const { badge, badgeTone } = turnBadge(turn);
  const sha = resolveStepSha(step, allSteps, card.changeUploads);
  const upload = matchStepUpload(step, sha, card.changeUploads);
  const shaDiffCheck = (step.conditions ?? []).find(isShaDiffOnlyCheck);
  const hasDiffItem = (shaDiffCheck?.items ?? []).some(item => item.key === 'diff');
  const showMetaTable = !!(sha || upload || shaDiffCheck);
  const hasPendingJudge = (step.conditions ?? []).some(
    c => c.type === 'judge' && c.state !== 'passed' && c.state !== 'released',
  );
  const activeAction = pendingAction(step.actions);
  const needsCheckSha = (step.conditions ?? []).some(
    c =>
      c.type === 'check' &&
      c.canReport &&
      c.items?.some(it => it.key === 'sha') &&
      (c.state !== 'passed' || (c.missing ?? []).includes('sha')),
  );
  const needsProtectSha = (step.conditions ?? []).some(c => c.type === 'protect' && c.canReportSha);
  const showDirectMarkDone =
    !!step.canMark &&
    canEdit &&
    !meta.isAwaitingApproval &&
    step.status !== 'done' &&
    !activeAction &&
    !step.decision?.open &&
    !needsCheckSha &&
    !needsProtectSha &&
    !turn.aiWorking;
  const showMoreMenu =
    canEdit &&
    step.status !== 'done' &&
    (meta.isAwaitingApproval
      ? (!!step.canMark && (meta.canApproveNow || step.phase === 'doing')) || !!step.canAssign
      : !!step.canMark || !!step.canAssign);

  const markStepDone = () => {
    const pSha = step.conditions?.find(cond => cond.type === 'protect')?.sha;
    action.mutate(
      {
        cardId: card.cardId,
        path: 'steps',
        body: {
          stepId: step.stepId,
          status: 'done',
          ...(pSha ? { sha: pSha } : {}),
        },
      },
      {
        onSuccess: res => {
          toast(t('步驟已標完成'));
          const r = res as unknown as {
            flowV2?: { state?: { pickParent?: boolean } };
            workflow?: CardDetail['workflow'];
          };
          if (r?.flowV2?.state?.pickParent || r?.workflow?.flowV2?.state?.pickParent) {
            onPickParent?.();
          }
        },
      },
    );
  };

  const renderApproveHint = (hasTarget: boolean) => (
    <p className="flow-approve-hint" data-flow-approve-hint>
      {hasTarget
        ? L('等你同意：看過比較再按。', 'Waiting for you: look at the diff before pressing.')
        : L('等你同意：看過內容再按。', 'Waiting for you: review before pressing.')}
      {upload && onOpenChanges && !diffOpened && (
        <span className="muted"> {L('你還沒打開過程式比較。', "You haven't opened the diff yet.")}</span>
      )}
    </p>
  );

  const renderCondition = (cond: FlowCondition) => {
    if (
      cond.type === 'protect' &&
      cond.approval == null &&
      !cond.canReportSha &&
      !cond.canDecide &&
      !cond.canUnhold &&
      !cond.canWithdraw &&
      !cond.held
    ) {
      return null;
    }

    const docsNodes =
      card.project &&
      (cond.reported ?? []).map(report =>
        report.docs?.length ? (
          <FlowReportFiles key={report.ref || report.key} project={card.project} docs={report.docs} />
        ) : null,
      );

    if (isShaDiffOnlyCheck(cond)) {
      const reportButtons =
        cond.canReport && cond.items?.some(item => item.key !== 'diff') ? (
          <div className="flow-stepbox-acts">
            {cond.items
              .filter(item => item.key !== 'diff')
              .map(item => {
                const ref = item.ref || item.key;
                const needSha =
                  item.key === 'sha' && (cond.state !== 'passed' || (cond.missing ?? []).includes(ref));
                return (
                  <button
                    key={ref}
                    type="button"
                    className={`btn small${needSha ? ' primary' : ''}`}
                    {...(needSha ? { 'data-act': 'flow-report-sha' } : {})}
                    onClick={() =>
                      onReportTarget({
                        stepId: step.stepId,
                        conditionId: cond.id,
                        key: ref,
                        itemType: item.key,
                        label: item.label || item.key,
                      })
                    }
                  >
                    {needSha
                      ? L('交版本…', 'Report version…')
                      : `${L('回報', 'Report')} ${item.label || item.key}`}
                  </button>
                );
              })}
          </div>
        ) : null;
      if (!reportButtons && !(cond.reported ?? []).some(r => r.docs?.length)) return null;
      return (
        <div key={cond.id} className="flow-cond">
          {reportButtons}
          {docsNodes}
        </div>
      );
    }

    if (cond.type === 'approve' || cond.type === 'approval') {
      const latestReject = cond.rejects?.at(-1);
      return (
        <div key={cond.id} className="flow-cond">
          {cond.state === 'waiting' && cond.canDecide && renderApproveHint(!!(upload || hasDiffItem))}
          {cond.state === 'waiting' && !cond.canDecide && hasPendingJudge && (
            <span className="muted">{L('檢查項目過完才能同意', 'Available after check items pass')}</span>
          )}
          {cond.state === 'escalated' && (
            <span>{cond.text || L('超過退回次數，等決定', 'Over the limit, waiting for a decision')}</span>
          )}
          {latestReject && cond.state === 'waiting' && (
            <p className="rv-comment bad">
              <b>{L('退回原因', 'Why it went back')}</b>
              {latestReject.by?.name ? ` · ${latestReject.by.name}` : ''}
              {latestReject.reason ? `：${latestReject.reason}` : ''}
            </p>
          )}
          <FlowCondActions card={card} step={step} cond={cond} meId={meId} />
        </div>
      );
    }

    if (cond.type === 'protect') {
      return (
        <div key={cond.id} className="flow-cond">
          {cond.state === 'waiting' && cond.canDecide && renderApproveHint(!!(upload || cond.sha))}
          {cond.held && (
            <p className="muted">
              {L('先擋著：', 'On hold: ')}
              {cond.held.reason}
            </p>
          )}
          {cond.canReportSha && (
            <button
              type="button"
              className="btn small"
              onClick={() =>
                onReportTarget({
                  stepId: step.stepId,
                  conditionId: cond.id,
                  key: 'sha',
                  label: L('版本 SHA', 'Version SHA'),
                })
              }
            >
              {L('交版本…', 'Report version…')}
            </button>
          )}
          {cond.canDecide && !!cond.choices?.length && (
            <button
              type="button"
              className="btn small primary"
              disabled={!cond.sha || action.isPending}
              onClick={() =>
                action.mutate({
                  cardId: card.cardId,
                  path: `steps/${encodeURIComponent(step.stepId)}/protect`,
                  body: { choice: 'approve', sha: cond.sha },
                })
              }
            >
              {cond.sha
                ? L(`同意 ${step.name} ${shortSha(cond.sha)}`, `Approve ${step.name} ${shortSha(cond.sha)}`)
                : L(`同意 ${step.name}（還沒交版本）`, `Approve ${step.name} (no version yet)`)}
            </button>
          )}
          <FlowCondActions card={card} step={step} cond={cond} meId={meId} />
        </div>
      );
    }

    return (
      <div key={cond.id} className="flow-cond">
        <span>
          {condTypeText(cond.type)}：{cond.text || cond.items?.map(i => i.label || i.key).join('、')} (
          {condStateText(cond.state)})
        </span>
        {cond.canReport && cond.items?.length ? (
          <div className="flow-stepbox-acts">
            {cond.items
              .filter(item => item.key !== 'diff')
              .map(item => {
                const ref = item.ref || item.key;
                const needSha =
                  item.key === 'sha' && (cond.state !== 'passed' || (cond.missing ?? []).includes(ref));
                return (
                  <button
                    key={ref}
                    type="button"
                    className={`btn small${needSha ? ' primary' : ''}`}
                    {...(needSha ? { 'data-act': 'flow-report-sha' } : {})}
                    onClick={() =>
                      onReportTarget({
                        stepId: step.stepId,
                        conditionId: cond.id,
                        key: ref,
                        itemType: item.key,
                        label: item.label || item.key,
                      })
                    }
                  >
                    {needSha
                      ? L('交版本…', 'Report version…')
                      : `${L('回報', 'Report')} ${item.label || item.key}`}
                  </button>
                );
              })}
          </div>
        ) : null}
        {docsNodes}
        {(cond.canJudge || cond.canManagerJudge) && (
          <div className="flow-stepbox-acts">
            <button
              type="button"
              className="btn small primary"
              data-act="flow-judge-pass"
              disabled={action.isPending}
              onClick={() => {
                const needReason =
                  cond.canManagerJudge || cond.turn === 'lead' || (!!cond.ai && cond.ai.result !== 'pass');
                if (needReason) {
                  const label = cond.canManagerJudge ? L('放行', 'Allow') : L('通過', 'Pass');
                  setJudgeReason('');
                  setJudgeAsk({
                    condId: cond.id,
                    result: 'pass',
                    title: `${label}：${step.name}`,
                    ok: label,
                    done: t('已判定通過'),
                    managerOverride: cond.canManagerJudge,
                  });
                  return;
                }
                void onRunStep(
                  step.stepId,
                  'judge',
                  { conditionId: cond.id, result: 'pass' },
                  t('已判定通過'),
                );
              }}
            >
              {cond.canManagerJudge ? L('放行', 'Allow') : L('通過', 'Pass')}
            </button>
            {cond.turn !== 'self' && (
              <button
                type="button"
                className="btn small"
                data-act="flow-judge-fail"
                disabled={action.isPending}
                onClick={() => {
                  setJudgeReason('');
                  setJudgeAsk({
                    condId: cond.id,
                    result: 'fail',
                    managerOverride: cond.canManagerJudge,
                    title: `${L('退回', 'Send back')}：${step.name}`,
                    ok: L('退回', 'Send back'),
                    done: t('已退回'),
                  });
                }}
              >
                {L('退回', 'Send back')}
              </button>
            )}
          </div>
        )}
        <FlowCondActions card={card} step={step} cond={cond} meId={meId} />
      </div>
    );
  };

  const missingLabels =
    shaDiffCheck && shaDiffCheck.state !== 'passed'
      ? (shaDiffCheck.missing ?? [])
          .map(
            ref =>
              shaDiffCheck.items?.find(it => (it.ref || it.key) === ref)?.label ||
              (ref === 'sha' ? L('版本（SHA）', 'Version (SHA)') : L('程式比較', 'Code diff')),
          )
          .join('、')
      : '';

  return (
    <div
      className={`flow-stepbox small ${turn.mine ? 'mine' : 'others'} strip-${turn.stripTone}`}
      data-flow-stepbox={step.stepId}
      data-turn={turn.mine ? 'me' : 'other'}
      data-strip={turn.stripTone}
    >
      <div className="flow-stepbox-h">
        <b>{step.name}</b>
        <span className={`flow-turn-badge${badgeTone !== 'default' ? ` ${badgeTone}` : ''}`} data-flow-badge>
          {badge}
        </span>
        {step.notes && <span className="muted">{step.notes}</span>}
        {showMoreMenu && (
          <div className="flow-more-wrap">
            <Menu
              className="av-menu flow-more-menu"
              label={L('更多步驟操作', 'More step actions')}
              trigger={
                <button
                  type="button"
                  className="btn small flow-more-btn"
                  data-act="flow-step-more"
                  aria-label={L('更多操作', 'More actions')}
                >
                  ⋯
                </button>
              }
            >
              {!showDirectMarkDone && step.canMark && !activeAction && (
                <MenuItem asChild>
                  <button
                    type="button"
                    data-act="flow-step-mark-done"
                    disabled={action.isPending}
                    onClick={markStepDone}
                  >
                    {L('標完成', 'Mark done')}
                  </button>
                </MenuItem>
              )}
              <MenuItem asChild>
                <button
                  type="button"
                  data-act="flow-step-ask"
                  onClick={() => onAskStep({ id: step.stepId, name: step.name })}
                >
                  {L('提問', 'Ask')}
                </button>
              </MenuItem>
              {step.canAssign && (
                <MenuItem asChild>
                  <button
                    type="button"
                    data-act="flow-step-assign"
                    onClick={() => onAssignStep({ id: step.stepId, name: step.name })}
                  >
                    {L('改派', 'Reassign')}
                  </button>
                </MenuItem>
              )}
            </Menu>
          </div>
        )}
      </div>

      {step.status !== 'done' && (turn.canProxy || (turn.aiWorking && turn.who)) && (
        <div className="flow-stepbox-turn" data-flow-turn>
          {L('輪到：', 'Turn: ')}
          <b>{formatTurnNames(turn.who)}</b>
          {turn.canProxy && (
            <span className="muted"> {L('（你也可以代為處理）', '(you can also handle this)')}</span>
          )}
        </div>
      )}

      {showMetaTable && (
        <div className="flow-commit-meta" data-flow-commit-meta={step.stepId}>
          {sha && (
            <div className="flow-commit-row">
              <span className="flow-commit-k">{L('版本', 'Version')}</span>
              <div className="flow-commit-v">
                <code className="flow-sha-pill" title={sha} data-flow-sha>
                  {shortSha(sha)}
                </code>
                <button
                  type="button"
                  className="btn small flow-copy-sha-btn"
                  data-act="flow-copy-sha"
                  onClick={() =>
                    void copyText(sha).then(ok => {
                      if (!ok) return;
                      setCopiedSha(true);
                      toast(L('已複製版本 SHA', 'Version SHA copied'));
                      setTimeout(() => setCopiedSha(false), 2000);
                    })
                  }
                >
                  {copiedSha ? L('已複製', 'Copied') : L('複製', 'Copy')}
                </button>
              </div>
            </div>
          )}
          {(upload || hasDiffItem) && (
            <div className="flow-commit-row">
              <span className="flow-commit-k">{L('程式比較', 'Code diff')}</span>
              <div className="flow-commit-v">
                {upload ? (
                  <>
                    {onOpenChanges && (
                      <button
                        type="button"
                        className="flow-diff-link"
                        data-act="flow-open-diff"
                        onClick={() => {
                          setDiffOpened(true);
                          onOpenChanges(upload.roundId);
                        }}
                      >
                        {L('看程式比較', 'View code diff')}
                      </button>
                    )}
                    <span>{L(`${upload.files} 個檔案`, `${upload.files} files`)}</span>
                    <span className="flow-diff-stats">
                      <span className="flow-diff-add">+{upload.added}</span>
                      <span className="flow-diff-del">-{upload.removed}</span>
                    </span>
                  </>
                ) : (
                  <span className="muted">{L('還沒上傳比較', 'No diff uploaded yet')}</span>
                )}
              </div>
            </div>
          )}
          {shaDiffCheck && (
            <div className="flow-commit-row">
              <span className="flow-commit-k">{L('檢查', 'Check')}</span>
              <div className="flow-commit-v">
                {shaDiffCheck.state === 'passed' ? (
                  <span className="flow-check-ok">
                    ✓ {hasDiffItem ? L('程式比較已過', 'Diff check passed') : L('檢查已過', 'Check passed')}
                  </span>
                ) : (
                  <span className="flow-check-missing">
                    {L('還缺：', 'Missing: ')}
                    {missingLabels || condStateText(shaDiffCheck.state)}
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {card.project &&
        allSteps
          .filter(previous => step.dependsOn?.includes(previous.stepId))
          .map(previous => {
            const docs = (previous.conditions ?? []).flatMap(cond =>
              (cond.reported ?? []).flatMap(report => report.docs ?? []),
            );
            return (
              docs.length > 0 && (
                <div key={previous.stepId} className="flow-prev-docs">
                  <div className="muted small">
                    {L(`「${previous.name}」交的`, `From “${previous.name}”`)}
                  </div>
                  <FlowReportFiles project={card.project} docs={docs} />
                </div>
              )
            );
          })}

      {step.builtin?.uploaded && step.builtin.uploaded.roundId !== upload?.roundId && (
        <div className="flow-builtin ok small">
          <b>✓ {L('比較已上傳', 'Comparison uploaded')}</b>{' '}
          <code>{shortSha(step.builtin.uploaded.version)}</code>
          {onOpenChanges && (
            <button
              type="button"
              className="link small"
              onClick={() => onOpenChanges(step.builtin?.uploaded?.roundId)}
            >
              {L('看比較 ›', 'View comparison ›')}
            </button>
          )}
        </div>
      )}

      {step.decision?.open && step.decision.options && (
        <div className="flow-decision-block">
          <p className="flow-stepbox-note" data-flow-decision-note>
            {step.decision.question?.trim() && step.decision.question.trim() !== step.name.trim()
              ? step.decision.question.trim()
              : L('選了就照那條路走。', 'Pick one and the card follows that path.')}
          </p>
          {step.decision.canChoose && (
            <div className="flow-stepbox-acts" data-flow-decision-acts>
              {step.decision.options.map(opt => (
                <button
                  key={opt.label}
                  type="button"
                  className="btn small primary"
                  disabled={action.isPending}
                  onClick={() =>
                    void onRunStep(
                      step.stepId,
                      'choose',
                      { optionId: opt.id || opt.label },
                      t('已選擇「{label}」', { label: opt.label }),
                    )
                  }
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {turn.aiWorking && !activeAction && !step.decision?.open && !meta.isAwaitingApproval && (
        <p className="flow-stepbox-note" data-flow-ai-hint>
          {L(
            'AI 做完會自己往下；你不用按。你可以到 ⋯ 提問。',
            "The AI moves on by itself; you don't need to press anything. You can ask a question in ⋯.",
          )}
        </p>
      )}

      {step.conditions?.map(renderCondition)}

      {(step.actions ?? [])
        .filter(act => act.state !== 'done')
        .slice(0, 1)
        .map(act => (
          <CardFlowQa key={act.id} cardId={card.cardId} action={act} />
        ))}

      {showDirectMarkDone && (
        <div className="flow-stepbox-acts">
          <button
            type="button"
            className="btn small primary"
            disabled={action.isPending}
            onClick={markStepDone}
          >
            {L('標完成', 'Mark done')}
          </button>
        </div>
      )}

      {meta.approvedRecord && !meta.isAwaitingApproval && step.status === 'done' && (
        <p className="muted small flow-approved-foot" data-flow-approved-foot>
          {[
            meta.approvedRecord.at ? shortTime(meta.approvedRecord.at) : '',
            sha ? L(`版本 ${shortSha(sha)}`, `version ${shortSha(sha)}`) : '',
            upload ? L('比較仍可點開。', 'the diff can still be opened.') : '',
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      )}

      {step.review &&
        step.status === 'review' &&
        (step.review.reviewers ?? []).some(r => r.participantId === meId && !r.result) && (
          <div className="flow-stepbox-acts flow-rv-acts">
            <button
              type="button"
              className="btn small primary"
              disabled={action.isPending}
              onClick={() =>
                void action
                  .mutateAsync({
                    cardId: card.cardId,
                    path: 'review',
                    // 伺服器要照送審的版本回覆（沒帶 version 回 409 VERSION_MISMATCH）；這一輪就是卡片目前的審查
                    body: {
                      version: card.review?.version,
                      roundId: card.review?.roundId,
                      result: 'pass',
                      comment: '',
                    },
                  })
                  .then(() => toast(t('審查通過')))
              }
            >
              {L('通過', 'Pass')}
            </button>
          </div>
        )}
      {judgeAsk && (
        <Modal
          title={judgeAsk.title}
          size="narrow"
          onClose={() => setJudgeAsk(null)}
          foot={
            <>
              <button type="button" className="btn" onClick={() => setJudgeAsk(null)}>
                {t('取消')}
              </button>
              <button
                type="submit"
                form="flow-judge-form"
                className="btn primary"
                disabled={action.isPending || !judgeReason.trim()}
              >
                {judgeAsk.ok}
              </button>
            </>
          }
        >
          <form
            id="flow-judge-form"
            className="stack"
            onSubmit={async (e: FormEvent) => {
              e.preventDefault();
              const trimmed = judgeReason.trim();
              if (!trimmed) return;
              await onRunStep(
                step.stepId,
                'judge',
                {
                  conditionId: judgeAsk.condId,
                  result: judgeAsk.result,
                  reason: trimmed,
                  ...(judgeAsk.managerOverride ? { managerOverride: true } : {}),
                },
                judgeAsk.done,
              );
              setJudgeAsk(null);
              setJudgeReason('');
            }}
          >
            <label>
              {L('原因（會留在卡片紀錄）', 'Reason (kept in the card log)')}
              <textarea
                rows={3}
                required
                maxLength={500}
                value={judgeReason}
                onChange={e => setJudgeReason(e.target.value)}
              />
            </label>
          </form>
        </Modal>
      )}
    </div>
  );
}
