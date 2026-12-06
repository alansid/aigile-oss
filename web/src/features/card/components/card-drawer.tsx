// 卡片抽屜主元件（.drawer-root > .drawer），組合詳情、編輯、決策、流程、審查、關聯、時間軸與行內回覆
import { Fragment, useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { keys } from '../../../shared/api/keys';
import { useParticipants, useProjects } from '../../../shared/api/queries';
import type { Me } from '../../../shared/api/types';
import { uploadCardAttachments } from '../../../shared/attachments';
import { NOTE_TYPE } from '../../../shared/cards';
import type { InlineSubmitPayload } from '../../../shared/inline-answer';
import { L, t } from '../../../shared/i18n';
import { toast } from '../../../shared/ui/toast';
import { canVerifyDone, cardDisplayStatus, isClosingSoon } from '../logic';
import { useCardAction, useCardDetail, usePatchCard, usePostMessage } from '../queries';
import { CardHandoverModal, CardLinkModal } from './card-action-modals';
import { CardCompose } from './card-compose';
import { CardDecisionSection } from './card-decision-section';
import { CardEditForm } from './card-edit-form';
import { CardFamilySection } from './card-family-section';
import { CardFilesSection } from './card-files-section';
import { CardFlowSection } from './card-flow-section';
import { CardReviewSection, ReviewChangesModal } from './card-review-section';
import { CardHandoverBox, CardLinksSection, CardTimeline, ShaChip } from './card-timeline';
import { CardTimingSection } from './card-timing-section';
import { NewCardModal } from './new-card-modal';

export interface CardDrawerProps {
  cardId: string | null;
  me: Me;
  readOnly?: boolean;
  onClose: () => void;
  onSelectCard?: (cardId: string) => void;
}

export function CardDrawer({ cardId, me, readOnly = false, onClose, onSelectCard }: CardDrawerProps) {
  const qc = useQueryClient();
  const { data: card, isLoading, error } = useCardDetail(cardId);
  const participants = useParticipants().data ?? [];
  const projects = useProjects().data?.items ?? [];
  const patchCard = usePatchCard();
  const cardAction = useCardAction();
  const postMsg = usePostMessage();

  const [editingCardId, setEditingCardId] = useState<string | null>(null);
  const [editPreset, setEditPreset] = useState<{ status?: string; focus?: 'blocker' } | null>(null);
  const editing = editingCardId === cardId;
  const setEditing = (next: boolean) => {
    setEditingCardId(next ? cardId : null);
    if (!next) setEditPreset(null);
  };
  const [handoverOpen, setHandoverOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [subCardOpen, setSubCardOpen] = useState(false);
  const [changesRound, setChangesRound] = useState<string | null | undefined>(undefined);
  const [sideOpen, setSideOpen] = useState(false);

  useEffect(() => {
    if (!cardId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !handoverOpen && !linkOpen && !subCardOpen && changesRound === undefined) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cardId, handoverOpen, linkOpen, subCardOpen, changesRound, onClose]);

  const ro = readOnly || !!(card && me.readOnlyIn?.includes(card.project));

  // 外框也會加 ro-here（唯讀專案）：抽屜只在自己需要時加上，關閉時還原，不清掉外框的
  useEffect(() => {
    if (!cardId || !ro) return;
    const had = document.body.classList.contains('ro-here');
    document.body.classList.add('ro-here');
    return () => {
      document.body.classList.toggle('ro-here', had);
    };
  }, [cardId, ro]);

  useEffect(() => {
    if (!card?.cardId || !card.workflow?.steps?.length) return;
    const q = /\?(.+)$/.exec(location.hash)?.[1];
    if (!q) return;
    const sp = new URLSearchParams(q);
    const target = sp.get('step') || sp.get('stepId') || sp.get('stepName');
    if (!target) return;
    const st = card.workflow.steps.find(s => s.stepId === target || s.name === target);
    const sid = st?.stepId ?? target;
    const box = document.querySelector<HTMLElement>(`#card-drawer [data-flow-stepbox="${CSS.escape(sid)}"]`);
    if (!box) return;
    box.scrollIntoView({ behavior: 'smooth', block: 'center' });
    box.classList.add('flash');
    const timer = window.setTimeout(() => box.classList.remove('flash'), 1200);
    return () => {
      window.clearTimeout(timer);
      box.classList.remove('flash');
    };
  }, [card?.cardId, card?.workflow?.steps]);

  if (!cardId) return null;

  const canEdit = !ro && me.memberType === 'human';
  const statusOptions =
    card?.type === NOTE_TYPE
      ? ['待處理', '已完成', '已封存']
      : ['待處理', '進行中', '受阻', '待確認', '已完成', '已封存'];

  async function handleStatusChange(nextStatus: string) {
    if (!card) return;
    if (nextStatus === '受阻') {
      setEditPreset({ status: '受阻', focus: 'blocker' });
      setEditingCardId(card.cardId);
      return;
    }
    await patchCard.mutateAsync({
      cardId: card.cardId,
      body: { status: nextStatus, version: card.version },
    });
    toast(L('已更新狀態', 'Status updated'));
  }

  async function handleCardReply(payload: InlineSubmitPayload) {
    if (!card) return;
    await uploadCardAttachments(payload.itemKey, card.project, card.cardId);
    await postMsg.mutateAsync({
      requestId: payload.requestId,
      text: `[回覆] ${card.cardId}：${payload.text}`,
      cardId: card.cardId,
      recipientIds: payload.recipients.map(r => r.id),
    });
    await qc.invalidateQueries({ queryKey: keys.cardDetail(card.cardId) });
    toast(
      payload.recipients.length
        ? t('已送出，通知 {names}', { names: payload.recipients.map(r => r.name).join('、') })
        : t('已送出（只留紀錄，沒有通知任何人）'),
    );
  }

  async function handleReopen() {
    if (!card) return;
    await patchCard.mutateAsync({
      cardId: card.cardId,
      body: { status: '待處理', version: card.version },
    });
    toast(t('已重新打開'));
  }

  async function handleVerify() {
    if (!card) return;
    await cardAction.mutateAsync({
      cardId: card.cardId,
      path: 'verify',
      body: { version: card.version },
    });
    toast(t('已驗收通過'));
  }

  return (
    <div id="card-drawer" className="drawer-root" data-testid="card-drawer">
      <div className="drawer-overlay" />
      <aside className="drawer" role="dialog" aria-modal="true" aria-labelledby="drawer-title">
        <div className="drawer-head">
          <div className="drawer-titles">
            <span className="cid">{cardId}</span>
            {card && (
              <>
                <span className="cst" data-st={card.status}>
                  {cardDisplayStatus(card)}
                </span>
                <h2 id="drawer-title">{card.title}</h2>
                <span className="muted small">
                  {t('建立')} {card.createdAt ? card.createdAt.slice(5, 16).replace('T', ' ') : ''}
                  {card.createdBy?.name ? ` · ${card.createdBy.name}` : ''}
                </span>
                <button
                  type="button"
                  className="link small side-toggle"
                  data-side-toggle=""
                  aria-expanded={sideOpen}
                  onClick={() => setSideOpen(v => !v)}
                >
                  {L('詳細資訊', 'Details')}
                </button>
                {card.type === NOTE_TYPE && (
                  <details className="ui-fold lock-line">
                    <summary>
                      {L(
                        '🔒 AI 看不到這張卡，除非你給它卡號。',
                        "🔒 AIs can't see this card unless you give them its number.",
                      )}{' '}
                      <span className="lock-more" data-nt>
                        {L('說明', 'More')}
                      </span>
                    </summary>
                    <p>
                      {L(
                        'AI 不會主動看到這張卡。下面的紀錄只存在卡片上，不會發到群組；你給 AI 卡號，它才讀得到卡片和紀錄。',
                        'AIs cannot see this card automatically. Notes below stay on the card and are not sent to the group; an AI can only read them if you give it the card ID.',
                      )}
                    </p>
                  </details>
                )}
              </>
            )}
          </div>
          <div className="drawer-acts">
            {card && canEdit && (
              <details className="st-menu">
                <summary className="btn small">{L('改狀態', 'Change status')} ▾</summary>
                <div className="st-list" role="menu">
                  {statusOptions.map(st => (
                    <button
                      key={st}
                      type="button"
                      className="st-it"
                      data-act="set-st"
                      data-st={st}
                      onClick={e => {
                        e.currentTarget.closest('details.st-menu')?.removeAttribute('open');
                        void handleStatusChange(st);
                      }}
                    >
                      {cardDisplayStatus({ type: card.type, status: st })}
                    </button>
                  ))}
                </div>
              </details>
            )}
            {card && canEdit && !editing && (
              <>
                <button
                  type="button"
                  className="btn small"
                  data-testid="card-handover-btn"
                  onClick={() => setHandoverOpen(true)}
                >
                  {t('交接')}
                </button>
                <button
                  type="button"
                  className="btn small"
                  data-testid="card-subcard-btn"
                  onClick={() => setSubCardOpen(true)}
                >
                  {L('開子卡', 'Sub-card')}
                </button>
                <button
                  type="button"
                  className="btn small drawer-edit"
                  data-act="edit"
                  data-testid="card-edit-btn"
                  title={t('編輯')}
                  onClick={() => setEditing(true)}
                >
                  {t('編輯')}
                </button>
              </>
            )}
            <button
              className="btn icon modal-x"
              type="button"
              data-close-drawer
              data-testid="card-drawer-close"
              aria-label={t('關閉')}
              title={t('關閉')}
              onClick={onClose}
            >
              ×
            </button>
          </div>
        </div>

        <div className="drawer-cols">
          {card && (
            <section
              className="drawer-side dside"
              style={sideOpen ? { display: 'block' } : undefined}
              aria-label={L('卡片資訊', 'Card details')}
            >
              <dl className="dfields">
                <dt>{t('狀態')}</dt>
                <dd>{cardDisplayStatus(card)}</dd>
                <dt>{t('專案')}</dt>
                <dd>{projects.find(p => p.id === card.project)?.name ?? card.project}</dd>
                <dt>{t('負責人')}</dt>
                <dd>{card.owner?.name ?? t('未指派')}</dd>
                {card.review?.version && (
                  <>
                    <dt>{L('版本', 'Version')}</dt>
                    <dd>
                      <ShaChip sha={card.review.version} />
                    </dd>
                  </>
                )}
                {card.waitFor && (
                  <>
                    <dt>{t('等誰')}</dt>
                    <dd>{card.waitFor.name}</dd>
                  </>
                )}
                {card.blocker && (
                  <>
                    <dt>{t('卡住原因')}</dt>
                    <dd>{card.blocker}</dd>
                  </>
                )}
                {card.parentId && (
                  <>
                    <dt>{L('母卡', 'Parent')}</dt>
                    <dd>
                      <button
                        type="button"
                        className="link small"
                        onClick={() => onSelectCard?.(card.parentId!)}
                      >
                        {card.parentId}
                      </button>
                    </dd>
                  </>
                )}
              </dl>
            </section>
          )}

          <div className="drawer-main">
            <div className="drawer-body">
              {isLoading && <p className="muted">{t('載入中…')}</p>}
              {error && <p className="error">{(error as Error).message}</p>}

              {card && (
                <>
                  {card.status === '已封存' && (
                    <div className="arch-note" role="status">
                      {t('已封存。內容和紀錄都還在，只是不在看板與 AI 預設查詢裡。')}
                      {canEdit && (
                        <div className="row">
                          <button
                            className="btn small"
                            type="button"
                            disabled={patchCard.isPending}
                            onClick={() => void handleReopen()}
                          >
                            {card.flow ? t('重新打開') : t('重新打開（改回待處理）')}
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {card.status === '已完成' && (card.verified || card.flow) && isClosingSoon(card) && (
                    <div className="dmarks">
                      <span className="pill-tag grey">{t('明天收起')}</span>
                      <span className="muted small">
                        {card.flow ? t('流程走完') : t('已驗證')}：{t('明天會自動收進已封存')}
                      </span>
                    </div>
                  )}

                  {canVerifyDone(card, me.participantId, me.memberType) && (
                    <div className="dmarks">
                      <span className="cmark wait">{t('等驗收')}</span>
                      <button
                        type="button"
                        className="btn small primary"
                        disabled={cardAction.isPending}
                        data-testid="card-verify-btn"
                        onClick={() => void handleVerify()}
                      >
                        {t('驗收通過')}
                      </button>
                    </div>
                  )}

                  <CardDecisionSection card={card} meId={me.participantId} members={participants} />

                  {editing ? (
                    <CardEditForm
                      card={card}
                      projects={projects}
                      participants={participants}
                      initialStatus={editPreset?.status}
                      focusField={editPreset?.focus}
                      onCancel={() => setEditing(false)}
                      onSaved={() => setEditing(false)}
                    />
                  ) : (
                    <>
                      <CardHandoverBox card={card} />
                      <CardFlowSection
                        card={card}
                        meId={me.participantId}
                        canEdit={canEdit}
                        onOpenChanges={roundId => setChangesRound(roundId ?? null)}
                      />
                      <CardFamilySection
                        card={card}
                        canEdit={canEdit}
                        onSelectCard={onSelectCard}
                        onOpenNewSubCard={() => setSubCardOpen(true)}
                      />
                      <CardReviewSection
                        card={card}
                        meId={me.participantId}
                        canRequest={canEdit}
                        onOpenChanges={roundId => setChangesRound(roundId ?? null)}
                      />

                      {(() => {
                        const isNote = card.type === NOTE_TYPE;
                        const fields: Array<[string, string | null | undefined]> = [
                          [isNote ? L('內容', 'Details') : L('背景／緣由', 'Details'), card.reason],
                          [L('下一步', 'Next step'), card.next],
                          [L('完成條件', 'Done when'), card.criteria],
                        ];
                        const filled = fields.filter(([, v]) => !!v);
                        const blank = fields.filter(([, v]) => !v).map(([k]) => k);
                        return (
                          <>
                            {!card.flow && (
                              <div className="dmeta">
                                <span className="dmeta-i">
                                  <span className="muted">
                                    {card.waitFor ? L('等誰', 'Waiting on') : L('卡住', 'Blocked')}
                                  </span>{' '}
                                  <span>{card.waitFor?.name || card.blocker || L('沒有', 'None')}</span>
                                </span>
                              </div>
                            )}
                            {filled.length > 0 && (
                              <dl className="dstack">
                                {filled.map(([k, v]) => (
                                  <Fragment key={k}>
                                    <dt>{k}</dt>
                                    <dd data-nt>{v}</dd>
                                  </Fragment>
                                ))}
                              </dl>
                            )}
                            {blank.length > 0 && (
                              <div className="dblank">
                                <span>
                                  <span className="dblank-l">{L('還沒填：', 'Not filled in yet:')}</span>
                                  {blank.map(k => (
                                    <span key={k} className="dblank-k">
                                      {k}
                                    </span>
                                  ))}
                                </span>
                                {canEdit && (
                                  <button
                                    type="button"
                                    className="btn small"
                                    data-act="edit"
                                    onClick={() => setEditing(true)}
                                  >
                                    {L('＋ 補上', '＋ Add')}
                                  </button>
                                )}
                              </div>
                            )}
                          </>
                        );
                      })()}
                    </>
                  )}

                  <CardFilesSection card={card} />
                  <CardLinksSection
                    card={card}
                    canEdit={canEdit}
                    onOpenCard={onSelectCard}
                    onOpenLinkModal={() => setLinkOpen(true)}
                  />
                  {!editing && <CardTimingSection card={card} />}
                  <CardTimeline key={card.cardId} card={card} />
                </>
              )}
            </div>

            {card && canEdit && !editing && (
              <CardCompose
                card={card}
                meId={me.participantId}
                participants={participants}
                onReplySubmit={handleCardReply}
              />
            )}
          </div>
        </div>
      </aside>

      {card && handoverOpen && (
        <CardHandoverModal
          card={card}
          participants={participants}
          meId={me.participantId}
          onClose={() => setHandoverOpen(false)}
        />
      )}

      {card && linkOpen && <CardLinkModal card={card} onClose={() => setLinkOpen(false)} />}

      {card && subCardOpen && (
        <NewCardModal
          meId={me.participantId}
          projects={projects}
          participants={participants}
          parentCard={card}
          onClose={() => setSubCardOpen(false)}
          onCreated={created => onSelectCard?.(created.cardId)}
        />
      )}

      {card && changesRound !== undefined && (
        <ReviewChangesModal
          card={card}
          initialRoundId={changesRound ?? undefined}
          onClose={() => setChangesRound(undefined)}
        />
      )}
    </div>
  );
}
