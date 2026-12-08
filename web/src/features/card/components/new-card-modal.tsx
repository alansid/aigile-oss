// 新增卡片彈窗（建卡、開子卡、從訊息建卡、卡片範本帶入與未填提醒）
import { useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Participant, Project } from '../../../shared/api/types';
import { useProjects } from '../../../shared/api/queries';
import { NOTE_TYPE, type Card, type Suggestion } from '../../../shared/cards';
import { L, t } from '../../../shared/i18n';
import { adminIdsOf, isReadOnly, memberIn } from '../../../shared/permissions/members';
import { Modal } from '../../../shared/ui/modal';
import { Select } from '../../../shared/ui/select';
import { toast } from '../../../shared/ui/toast';
import { buildNewCardBody, evalTemplateChecks, suggestionBody, templateLabel } from '../logic';
import { useApplySuggestion, useCreateCard, useProjectCardTemplates, useProjectWorkflow } from '../queries';
import type { CardTemplate, TemplateCheckFailure } from '../types';

export interface NewCardModalProps {
  meId: string;
  projects: Project[];
  defaultProject?: string;
  participants: Participant[];
  parentCard?: Card;
  sourceMessage?: { messageId: string; text: string; project?: string; authorName?: string };
  /** AI 的建卡建議：帶入內容，送出走建議的 apply */
  suggestion?: Suggestion;
  onClose: () => void;
  onCreated?: (card: Card) => void;
}

export function NewCardModal({
  meId,
  projects,
  defaultProject = '',
  participants,
  parentCard,
  sourceMessage,
  suggestion,
  onClose,
  onCreated,
}: NewCardModalProps) {
  const navigate = useNavigate();
  const createCard = useCreateCard();
  const applySuggestion = useApplySuggestion();
  const suggested = suggestion?.create;
  const initialProject =
    parentCard?.project ||
    projects.find(p => p.id === suggestion?.project)?.id ||
    sourceMessage?.project ||
    defaultProject ||
    (projects.length === 1 ? projects[0].id : '');

  const [project, setProject] = useState(initialProject);
  const [title, setTitle] = useState(() => {
    if (!sourceMessage) return suggested?.title ?? '';
    const plain = sourceMessage.text.replace(/^\s*\[[^\]\n]{1,40}\]\s?/, '').trim();
    return plain.split('\n')[0].slice(0, 100);
  });
  const [type, setType] = useState(suggested?.type === '阻塞' ? '阻塞' : '工作');
  const [ownerId, setOwnerId] = useState(suggested?.owner?.participantId ?? '');
  const [status, setStatus] = useState('待處理');
  const [reason, setReason] = useState(() =>
    sourceMessage
      ? sourceMessage.text
          .replace(/^\s*\[[^\]\n]{1,40}\]\s?/, '')
          .trim()
          .slice(0, 500)
      : (suggested?.reason ?? ''),
  );
  const [next, setNext] = useState(suggested?.next ?? '');
  const [criteria, setCriteria] = useState(suggested?.criteria ?? '');
  const [waitForId, setWaitForId] = useState(suggested?.waitFor?.participantId ?? '');
  const [flowId, setFlowId] = useState('');
  const [question, setQuestion] = useState('');
  const [recommendation, setRecommendation] = useState('');
  const [optionsText, setOptionsText] = useState('');
  const [impact, setImpact] = useState('');
  const [deciderId, setDeciderId] = useState(meId);
  const [afterNext, setAfterNext] = useState('');
  const [selectedTpl, setSelectedTpl] = useState<CardTemplate | null>(null);
  const [tplFails, setTplFails] = useState<TemplateCheckFailure[]>([]);
  const [warnedOnce, setWarnedOnce] = useState(false);
  const [error, setError] = useState('');
  const [requestId] = useState(
    () => `web_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
  );

  const templatesQuery = useProjectCardTemplates(project || null);
  const workflowQuery = useProjectWorkflow(project || null);

  const enabledTemplates = useMemo(
    () => (templatesQuery.data?.templates ?? []).filter(tpl => tpl.enabled !== false),
    [templatesQuery.data],
  );
  const v2Flows = useMemo(
    () => (workflowQuery.data?.flows ?? []).filter(f => f.steps?.some(s => s.version === 2)),
    [workflowQuery.data],
  );

  const isNote = type === NOTE_TYPE;
  const isDecision = type === '決策';
  const projData = useProjects().data;
  const admins = adminIdsOf(projData);
  const crossRoleIds = projData?.crossRoleIds ?? [];
  const canOwnIn = (p: Participant, pj: string) =>
    !!pj &&
    p.status !== 'disabled' &&
    p.status !== 'deleted' &&
    p.memberType !== 'system' &&
    (!isNote || p.memberType === 'human') &&
    (crossRoleIds.includes(p.participantId) || memberIn(p, pj, admins)) &&
    !isReadOnly(projData?.readOnly, p, pj);
  const owners = useMemo(
    () => (project ? participants.filter(p => canOwnIn(p, project)) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [participants, project, isNote, projData],
  );
  const effectiveOwnerId = owners.some(p => p.participantId === ownerId) ? ownerId : '';
  const people = participants.filter(p => !isNote || p.memberType === 'human');
  const humans = participants.filter(p => p.memberType === 'human');

  function applyTemplate(tpl: CardTemplate | null) {
    setSelectedTpl(tpl);
    setTplFails([]);
    setWarnedOnce(false);
    if (!tpl) return;
    if (!title.trim() && tpl.titlePrefix) setTitle(tpl.titlePrefix);
    if (tpl.type) setType(tpl.type);
    if (!reason.trim() && tpl.reason) setReason(tpl.reason);
    if (!criteria.trim() && tpl.criteria) setCriteria(tpl.criteria);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!project) {
      setError(t('請選擇專案'));
      return;
    }

    if (selectedTpl && !warnedOnce) {
      const fails = evalTemplateChecks(selectedTpl, { title, reason, criteria });
      if (fails.length) {
        setTplFails(fails);
        setWarnedOnce(true);
        return;
      }
    }

    const body = buildNewCardBody({
      title,
      project,
      type,
      ownerId: effectiveOwnerId,
      status,
      reason,
      next,
      criteria,
      waitForId,
      flowId,
      question,
      recommendation,
      options: optionsText,
      impact,
      deciderId,
      afterNext,
      templateId: selectedTpl?.id,
      requestId,
      ...(sourceMessage ? { messageIds: [sourceMessage.messageId] } : {}),
      ...(parentCard ? { parent: parentCard.cardId } : {}),
    });

    try {
      const created = suggestion
        ? await applySuggestion.apply(suggestion.suggestionId, suggestionBody(body))
        : await createCard.mutateAsync(body);
      if (created.type === NOTE_TYPE) {
        const slug = projects.find(item => item.id === created.project)?.slug || created.project;
        toast(L('已存到總覽 › 備忘', 'Saved in Overview › Notes'), 6000, {
          label: L('查看備忘', 'View notes'),
          run: () => void navigate(`/p/${encodeURIComponent(slug)}/work?notes=1`),
        });
      } else {
        toast(t('已建立 {id}', { id: created.cardId }));
      }
      onCreated?.(created);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  const modalTitle = parentCard
    ? L('開新子卡', 'New sub-card')
    : suggestion
      ? t('編輯後採用建議')
      : sourceMessage
        ? t('從訊息建立卡片')
        : t('新增卡片');

  return (
    <Modal
      title={modalTitle}
      size="form"
      onClose={onClose}
      foot={
        <>
          <button type="button" className="btn" onClick={onClose}>
            {t('取消')}
          </button>
          <button
            type="submit"
            form="card-new-form"
            className="btn primary"
            disabled={createCard.isPending || applySuggestion.isPending}
            data-testid="new-card-submit"
          >
            {createCard.isPending
              ? t('建立中…')
              : warnedOnce
                ? t('照樣建立')
                : isNote
                  ? L('建立備忘', 'Create note')
                  : t('建立卡片')}
          </button>
        </>
      }
    >
      <form
        id="card-new-form"
        className="stack"
        data-testid="new-card-form"
        onSubmit={e => void handleSubmit(e)}
      >
        {suggestion && (
          <div className="warn-box">
            {L(
              `${suggestion.from?.name || 'AI'} 的建議：${suggestion.why ?? ''}`,
              `${suggestion.from?.name || 'AI'} suggests: ${suggestion.why ?? ''}`,
            )}
          </div>
        )}
        {parentCard && (
          <p className="family-parent">
            ↑ {L('母卡', 'Parent')} {parentCard.cardId} · {parentCard.title}
          </p>
        )}

        {enabledTemplates.length > 0 && (
          <div className="field">
            <span className="field-label">{t('範本')}</span>
            <div className="ctpl-bar" role="group" aria-label={t('範本')}>
              <button
                type="button"
                className="ctpl-pill"
                aria-pressed={!selectedTpl}
                onClick={() => applyTemplate(null)}
              >
                {t('空白')}
              </button>
              {enabledTemplates.map(tpl => (
                <button
                  key={tpl.id}
                  type="button"
                  className="ctpl-pill"
                  aria-pressed={selectedTpl?.id === tpl.id}
                  onClick={() => applyTemplate(tpl)}
                >
                  {templateLabel(tpl)}
                </button>
              ))}
            </div>
          </div>
        )}

        <label>
          {t('標題')}
          <input
            name="title"
            required
            maxLength={100}
            placeholder={t('一句話說明要做什麼')}
            value={title}
            onChange={e => setTitle(e.target.value)}
          />
        </label>

        {!parentCard && (
          <label>
            {t('專案（必填）')}
            <Select
              label={t('專案（必填）')}
              disabled={projects.length === 1}
              value={project}
              options={[
                ...(projects.length !== 1 ? [{ value: '', label: '請選擇專案' }] : []),
                ...projects.map(p => ({ value: p.id, label: p.name, keep: true })),
              ]}
              onChange={v => {
                setProject(v);
                setSelectedTpl(null);
                if (
                  ownerId &&
                  (!v || !participants.some(p => p.participantId === ownerId && canOwnIn(p, v)))
                ) {
                  setOwnerId('');
                }
              }}
            />
          </label>
        )}

        <label>
          {t('負責人')}
          <Select
            label={t('負責人')}
            member
            disabled={!project}
            value={effectiveOwnerId}
            options={[
              { value: '', label: '未指派' },
              ...owners.map(p => ({ value: p.participantId, label: p.name })),
            ]}
            onChange={setOwnerId}
          />
        </label>

        <div className="field">
          <span className="field-label">{t('類型')}</span>
          <div className="seg-scope full" role="group">
            {[
              ['工作', t('工作')],
              ...(suggestion ? [] : [['決策', t('決策')]]),
              [NOTE_TYPE, L('備忘', 'Note')],
            ].map(([val, lbl]) => (
              <button
                key={val}
                type="button"
                aria-pressed={(type === '阻塞' ? '工作' : type) === val}
                onClick={() => setType(val)}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        {!suggestion &&
          workflowQuery.data?.flowV2 &&
          workflowQuery.data.mode === 'configured' &&
          type === '工作' &&
          v2Flows.length > 0 && (
            <label>
              {L('流程', 'Workflow')}
              <Select
                label={L('流程', 'Workflow')}
                value={flowId}
                options={[
                  { value: '', label: L('依卡片類型', 'Default for this card type'), keep: true },
                  ...v2Flows.map(f => ({ value: f.id, label: f.name, keep: true })),
                  { value: '_manual_', label: L('不走流程', 'No workflow'), keep: true },
                ]}
                onChange={setFlowId}
              />
            </label>
          )}

        {isNote && (
          <div className="lockbar">
            <span>
              <b>{t('AI 不會主動看到')}</b>
              {t('：不出現在 AI 的看板、卡片清單、團隊狀態，也不發通知或群組訊息。')}
            </span>
          </div>
        )}

        <details className="ui-fold" open={isDecision || isNote || !!selectedTpl || !!sourceMessage}>
          <summary>
            <svg
              className="ui-chev"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <path d="m9 5 7 7-7 7" />
            </svg>
            {t('更多欄位')} <small className="muted">{t('原因、狀態、下一步、完成條件、等誰')}</small>
          </summary>
          <div className="stack nc-more-body">
            {isDecision && (
              <div className="stack">
                <label>
                  {t('決策問題')}
                  <input
                    name="question"
                    maxLength={200}
                    placeholder={t('留白＝同標題')}
                    value={question}
                    onChange={e => setQuestion(e.target.value)}
                  />
                </label>
                <label>
                  {t('建議方案')}
                  <textarea
                    name="recommendation"
                    rows={2}
                    maxLength={500}
                    value={recommendation}
                    onChange={e => setRecommendation(e.target.value)}
                  />
                </label>
                <label>
                  {t('選項')}
                  <textarea
                    name="options"
                    rows={2}
                    placeholder={t('每行一個，最多 4 個；留白＝「同意」')}
                    value={optionsText}
                    onChange={e => setOptionsText(e.target.value)}
                  />
                </label>
                <div className="two-col">
                  <label>
                    {t('影響')}
                    <input
                      name="impact"
                      maxLength={200}
                      value={impact}
                      onChange={e => setImpact(e.target.value)}
                    />
                  </label>
                  <label>
                    {t('決策者')}
                    <Select
                      label={t('決策者')}
                      member
                      value={deciderId}
                      options={humans.map(p => ({ value: p.participantId, label: p.name }))}
                      onChange={setDeciderId}
                    />
                  </label>
                </div>
                <label>
                  {t('決定後')}
                  <input
                    name="afterNext"
                    maxLength={300}
                    value={afterNext}
                    onChange={e => setAfterNext(e.target.value)}
                  />
                </label>
              </div>
            )}

            <label>
              <span>{isNote ? t('內容') : t('原因')}</span>
              <textarea
                name="reason"
                rows={3}
                maxLength={500}
                placeholder={t('為什麼要做')}
                value={reason}
                onChange={e => setReason(e.target.value)}
              />
            </label>

            {!isNote && !isDecision && !suggestion && (
              <label>
                {t('狀態')}
                <Select
                  label={t('狀態')}
                  value={status}
                  options={['待處理', '進行中'].map(st => ({ value: st, label: st }))}
                  onChange={setStatus}
                />
              </label>
            )}

            {!isDecision && (
              <>
                <label>
                  {t('下一步')}
                  <textarea
                    name="next"
                    rows={2}
                    maxLength={300}
                    value={next}
                    onChange={e => setNext(e.target.value)}
                  />
                </label>
                <label>
                  {t('完成條件')}
                  <textarea
                    name="criteria"
                    rows={2}
                    maxLength={500}
                    value={criteria}
                    onChange={e => setCriteria(e.target.value)}
                  />
                </label>
                <label>
                  {t('等誰')}
                  <Select
                    label={t('等誰')}
                    member
                    value={waitForId}
                    options={[
                      { value: '', label: '不用等人' },
                      ...people.map(p => ({ value: p.participantId, label: p.name })),
                    ]}
                    onChange={setWaitForId}
                  />
                </label>
              </>
            )}
          </div>
        </details>

        {tplFails.length > 0 && (
          <div className="ctpl-warn" role="status">
            <div className="ctpl-warn-title">{t('還有 {n} 項沒填：', { n: tplFails.length })}</div>
            <ul>
              {tplFails.map((f, i) => (
                <li key={i}>
                  {f.section}（{f.why}）
                </li>
              ))}
            </ul>
          </div>
        )}

        <p className="muted small">{t('卡片內容所有成員都看得到，請勿填入內部路徑、程式碼或客戶個資。')}</p>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </form>
    </Modal>
  );
}
