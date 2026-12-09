// 流程步驟「🔔 通知」設定區（PLAT-792）：送給連線／專案群組／人／角色、時機複選、就地新增連線、決策點／暫停／已刪除／唯讀狀態
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../../shared/api/api';
import { useParticipants } from '../../../shared/api/queries';
import type { Participant } from '../../../shared/api/types';
import { L } from '../../../shared/i18n';
import { Select, type SelectOption } from '../../../shared/ui/select';
import type { FlowHookEvent, FlowHookTarget, FlowStepHookConfig, WorkflowStepConfig } from '../types';
import { ConnectionDialog } from './automation/connection-dialog';
import type { FlowAutomationResponse, FlowConnection } from './automation/types';
import './workflow-step-notifications.css';

const ADD_CONN_VALUE = '__add_conn__';
const MAX_HOOKS = 10;
const EVENT_ORDER: FlowHookEvent[] = ['start', 'done', 'back', 'stuck'];

export interface HookRow {
  rowKey: string;
  to: FlowHookTarget | null;
  events: FlowHookEvent[];
}

export function hookTargetKey(to: FlowHookTarget): string {
  if (to.kind === 'group' || to.kind === 'lead') return to.kind;
  return `${to.kind}:${to.id}`;
}

export function hookTargetFromKey(v: string): FlowHookTarget | null {
  if (!v || v === ADD_CONN_VALUE) return null;
  if (v === 'group') return { kind: 'group' };
  if (v === 'lead') return { kind: 'lead' };
  const idx = v.indexOf(':');
  if (idx <= 0) return null;
  const kind = v.slice(0, idx);
  const id = v.slice(idx + 1);
  if (!id) return null;
  if (kind === 'conn' || kind === 'person' || kind === 'role') return { kind, id };
  return null;
}

export function groupHooksToRows(hooks: FlowStepHookConfig[] = []): HookRow[] {
  const rows: HookRow[] = [];
  const byTarget = new Map<string, HookRow>();
  for (const h of hooks) {
    if (!h?.to) continue;
    const key = hookTargetKey(h.to);
    const existing = byTarget.get(key);
    if (existing) {
      if (!existing.events.includes(h.ev)) existing.events.push(h.ev);
    } else {
      const row: HookRow = { rowKey: key, to: h.to, events: [h.ev] };
      byTarget.set(key, row);
      rows.push(row);
    }
  }
  return rows;
}

function makeHookId(used: Set<string>): string {
  for (let i = 0; i < 20; i += 1) {
    const id = `hk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    if (!used.has(id)) {
      used.add(id);
      return id;
    }
  }
  const fallback = `hk_${used.size + 1}`;
  used.add(fallback);
  return fallback;
}

export function flattenRowsToHooks(
  rows: HookRow[],
  existing: FlowStepHookConfig[] = [],
  isDecision = false,
): FlowStepHookConfig[] {
  const reused = new Map<string, string>();
  const usedIds = new Set<string>();
  for (const h of existing) {
    if (!h?.to || !h.id) continue;
    reused.set(`${hookTargetKey(h.to)}|${h.ev}`, h.id);
    usedIds.add(h.id);
  }
  const out: FlowStepHookConfig[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (!row.to) continue;
    const tKey = hookTargetKey(row.to);
    for (const ev of EVENT_ORDER) {
      if (!row.events.includes(ev)) continue;
      if (isDecision && ev === 'back') continue;
      const pair = `${tKey}|${ev}`;
      if (seen.has(pair)) continue;
      seen.add(pair);
      const id = reused.get(pair) ?? makeHookId(usedIds);
      out.push({ id, ev, to: row.to });
      if (out.length >= MAX_HOOKS) return out;
    }
  }
  return out;
}

export function hookEventLabel(ev: FlowHookEvent, isDecision = false): string {
  if (ev === 'start') return L('開始', 'Starts');
  if (ev === 'done') return isDecision ? L('決定後', 'Decided') : L('做完', 'Done');
  if (ev === 'back') return L('被退回', 'Sent back');
  return L('卡住', 'Stuck');
}

export function formatHookTargetLabel(
  to: FlowHookTarget,
  connections: FlowConnection[],
  people: Participant[],
): string {
  if (to.kind === 'group') return L('專案群組', 'Project group');
  if (to.kind === 'lead') return L('專案負責人', 'Project lead');
  if (to.kind === 'role') return L(`角色：${to.id}`, `Role: ${to.id}`);
  if (to.kind === 'person') {
    return people.find(p => p.participantId === to.id)?.name ?? L('已離開的成員', 'Former member');
  }
  return connections.find(c => c.id === to.id)?.name ?? L('已刪除的連線', 'Deleted connection');
}

/** 流程圖 🔔 tooltip 用：把步驟本身的 hooks 和連線端勾到這一步的 events 合併列成幾行 */
export function stepNotificationLines(
  step: WorkflowStepConfig,
  flowId: string | undefined,
  connections: FlowConnection[],
  people: Participant[],
): string[] {
  const isDecision = step.kind === 'decision' || !!step.decision;
  const combined: FlowStepHookConfig[] = [...(step.hooks ?? [])];
  for (const conn of connections) {
    if (conn.kind === 'act' || !conn.enabled) continue;
    for (const ev of conn.events ?? []) {
      const matchStep = ev.step === '*' || ev.step === step.id;
      const matchFlow = !ev.flow || !flowId || ev.flow === flowId || flowId.startsWith(`${ev.flow}-`);
      if (!matchStep || !matchFlow) continue;
      const dup = combined.some(h => h.ev === ev.ev && h.to.kind === 'conn' && h.to.id === conn.id);
      if (!dup) {
        combined.push({ id: `c_${conn.id}_${ev.ev}`, ev: ev.ev, to: { kind: 'conn', id: conn.id } });
      }
    }
  }
  return groupHooksToRows(combined)
    .filter(r => r.to && r.events.length > 0)
    .map(r => {
      const evs = EVENT_ORDER.filter(ev => r.events.includes(ev) && !(isDecision && ev === 'back'))
        .map(ev => hookEventLabel(ev, isDecision))
        .join(L('、', ', '));
      return `${evs} → ${formatHookTargetLabel(r.to!, connections, people)}`;
    });
}

function buildTargetOptions(
  connections: FlowConnection[],
  people: Participant[],
  project: string,
  current: FlowHookTarget | null,
  canManage: boolean,
  usedKeys: Set<string>,
): SelectOption[] {
  const options: SelectOption[] = [];
  const connGroup = L('連線（已建好的）', 'Connections (already set up)');
  const notifyConns = connections.filter(c => c.kind !== 'act');
  for (const conn of notifyConns) {
    const val = `conn:${conn.id}`;
    const isCurrent = current?.kind === 'conn' && current.id === conn.id;
    options.push({
      value: val,
      label: conn.name,
      desc: conn.enabled ? L('連線', 'Connection') : L('連線 · 已暫停', 'Connection · Paused'),
      group: connGroup,
      disabled: !isCurrent && usedKeys.has(val),
      keep: true,
    });
  }
  if (current?.kind === 'conn' && !notifyConns.some(c => c.id === current.id)) {
    options.push({
      value: `conn:${current.id}`,
      label: L('已刪除的連線', 'Deleted connection'),
      desc: L('已刪除', 'Deleted'),
      group: connGroup,
      keep: true,
    });
  }

  const projGroup = L('這個專案', 'This project');
  options.push({
    value: 'group',
    label: L('專案群組', 'Project group'),
    desc: L('群組', 'Group'),
    group: projGroup,
    disabled: current?.kind !== 'group' && usedKeys.has('group'),
    keep: true,
  });

  const members = people.filter(
    p =>
      p.memberType !== 'system' &&
      p.status !== 'disabled' &&
      p.status !== 'deleted' &&
      !!p.projects?.includes(project),
  );
  const roles = new Set<string>();
  for (const p of members) {
    const r = p.memberType === 'human' ? p.projectRoles?.[project] : p.roleKey;
    if (r) roles.add(r);
  }
  if (current?.kind === 'role') roles.add(current.id);

  for (const p of members.filter(m => m.memberType === 'human')) {
    const val = `person:${p.participantId}`;
    const isCurrent = current?.kind === 'person' && current.id === p.participantId;
    options.push({
      value: val,
      label: p.name,
      desc: L('人', 'Person'),
      group: projGroup,
      disabled: !isCurrent && usedKeys.has(val),
      keep: true,
    });
  }
  for (const p of members.filter(m => m.memberType === 'ai')) {
    const val = `person:${p.participantId}`;
    const isCurrent = current?.kind === 'person' && current.id === p.participantId;
    options.push({
      value: val,
      label: p.name,
      desc: 'AI',
      group: projGroup,
      disabled: !isCurrent && usedKeys.has(val),
      keep: true,
    });
  }
  for (const role of [...roles].sort()) {
    const val = `role:${role}`;
    const isCurrent = current?.kind === 'role' && current.id === role;
    options.push({
      value: val,
      label: L(`角色：${role}`, `Role: ${role}`),
      desc: L('角色', 'Role'),
      group: projGroup,
      disabled: !isCurrent && usedKeys.has(val),
      keep: true,
    });
  }
  options.push({
    value: 'lead',
    label: L('專案負責人', 'Project lead'),
    desc: L('負責人', 'Lead'),
    group: projGroup,
    disabled: current?.kind !== 'lead' && usedKeys.has('lead'),
    keep: true,
  });

  if (current?.kind === 'person' && !options.some(o => o.value === `person:${current.id}`)) {
    options.push({
      value: `person:${current.id}`,
      label: L('已離開的成員', 'Former member'),
      desc: L('已離開', 'Former'),
      group: projGroup,
      keep: true,
    });
  }

  if (canManage) {
    options.push({
      value: ADD_CONN_VALUE,
      label: L('＋ 新增連線…', '+ Add a connection…'),
      desc: L('例如 Discord、Slack', 'e.g. Discord, Slack'),
      keep: true,
    });
  }

  return options;
}

export function WorkflowStepNotifications({
  project,
  step,
  onChange,
}: {
  project: string;
  step: WorkflowStepConfig;
  onChange: (patch: Partial<WorkflowStepConfig>) => void;
}) {
  const client = useQueryClient();
  const people = useParticipants().data ?? [];
  const base = `/api/projects/${encodeURIComponent(project)}/flow-ext`;
  const key = ['flow-ext', project];
  const { data } = useQuery({
    queryKey: key,
    queryFn: () => api<FlowAutomationResponse>(base),
  });

  const [draftOpen, setDraftOpen] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogReplaceKey, setDialogReplaceKey] = useState<string | null>(null);
  const [justCreatedId, setJustCreatedId] = useState<string | null>(null);
  const [eventHintRow, setEventHintRow] = useState<string | null>(null);

  const isDecision = step.kind === 'decision' || !!step.decision;
  const hooks = step.hooks ?? [];
  const rows = groupHooksToRows(hooks);
  const connections = data?.connections ?? [];
  const notifyConns = connections.filter(c => c.kind !== 'act');
  const canManage = data ? !!data.canManage : true;
  const usedKeys = new Set(rows.map(r => r.rowKey));
  const atLimit = hooks.length >= MAX_HOOKS;

  function commitRows(nextRows: HookRow[]) {
    const nextHooks = flattenRowsToHooks(nextRows, hooks, isDecision);
    onChange({ hooks: nextHooks.length ? nextHooks : undefined });
  }

  function handleSelectTarget(rowKey: string | null, value: string) {
    if (value === ADD_CONN_VALUE) {
      setDialogReplaceKey(rowKey);
      setDialogOpen(true);
      return;
    }
    const target = hookTargetFromKey(value);
    if (!target) return;
    setEventHintRow(null);
    if (rowKey === null) {
      const nextRows: HookRow[] = [...rows, { rowKey: hookTargetKey(target), to: target, events: ['done'] }];
      commitRows(nextRows);
      setDraftOpen(false);
    } else {
      const nextRows = rows.map(r =>
        r.rowKey === rowKey ? { ...r, rowKey: hookTargetKey(target), to: target } : r,
      );
      commitRows(nextRows);
    }
  }

  function handleToggleEvent(rowKey: string, ev: FlowHookEvent) {
    if (!canManage) return;
    if (isDecision && ev === 'back') return;
    const row = rows.find(r => r.rowKey === rowKey);
    if (!row) return;
    const has = row.events.includes(ev);
    if (has && row.events.length <= 1) {
      setEventHintRow(rowKey);
      return;
    }
    if (!has && hooks.length >= MAX_HOOKS) return;
    setEventHintRow(null);
    const nextEvents = has ? row.events.filter(x => x !== ev) : [...row.events, ev];
    commitRows(rows.map(r => (r.rowKey === rowKey ? { ...r, events: nextEvents } : r)));
  }

  function handleRemoveRow(rowKey: string) {
    if (!canManage) return;
    setEventHintRow(null);
    if (justCreatedId && rowKey === `conn:${justCreatedId}`) setJustCreatedId(null);
    commitRows(rows.filter(r => r.rowKey !== rowKey));
  }

  function handleConnectionCreated(next: FlowAutomationResponse) {
    client.setQueryData(key, next);
    setDialogOpen(false);
    if (!next.created) return;
    const target: FlowHookTarget = { kind: 'conn', id: next.created };
    setJustCreatedId(next.created);
    if (dialogReplaceKey) {
      commitRows(
        rows.map(r =>
          r.rowKey === dialogReplaceKey ? { ...r, rowKey: hookTargetKey(target), to: target } : r,
        ),
      );
    } else {
      commitRows([...rows, { rowKey: hookTargetKey(target), to: target, events: ['done'] }]);
    }
    setDialogReplaceKey(null);
    setDraftOpen(false);
  }

  const draftOptions = [
    { value: '', label: L('選一個…', 'Pick one…'), disabled: true, keep: true },
    ...buildTargetOptions(connections, people, project, null, canManage, usedKeys),
  ];

  return (
    <section
      className="wf-notify stack"
      aria-label={L('通知', 'Notifications')}
      data-testid="workflow-step-notifications"
    >
      <div className="wf-notify-head">
        <b>🔔 {L('通知', 'Notifications')}</b>
        {rows.length > 0 && (
          <span className="muted small" data-testid="wf-notify-count">
            {L(`${rows.length} 條`, `${rows.length}`)}
          </span>
        )}
      </div>
      <p className="muted small wf-notify-desc">
        {L(
          '這一步發生什麼事時，送到哪裡。可以加好幾條。',
          'When something happens on this step, send it somewhere. You can add several.',
        )}
      </p>

      {rows.map(row => {
        const target = row.to!;
        const conn = target.kind === 'conn' ? connections.find(c => c.id === target.id) : undefined;
        const isDeletedConn = target.kind === 'conn' && !!data && !conn;
        const isPausedConn = !!conn && !conn.enabled;
        const isJustCreated = target.kind === 'conn' && target.id === justCreatedId;
        const options = buildTargetOptions(connections, people, project, target, canManage, usedKeys);
        return (
          <div
            key={row.rowKey}
            className={`wf-notify-card${isDeletedConn ? ' is-deleted' : ''}${isPausedConn ? ' is-paused' : ''}`}
            data-wf-notify-row={row.rowKey}
          >
            <div className="wf-notify-row">
              <span className="wf-notify-lbl">{L('送給', 'To')}</span>
              <div className="wf-notify-sel">
                <Select
                  label={L('送給', 'To')}
                  disabled={!canManage}
                  value={hookTargetKey(target)}
                  options={options}
                  onChange={v => handleSelectTarget(row.rowKey, v)}
                />
                {isJustCreated && <span className="wf-notify-new-tag">{L('剛建好', 'Just created')}</span>}
              </div>
              {canManage && (
                <button
                  type="button"
                  className="ic wf-notify-rm"
                  aria-label={L('移除這條通知', 'Remove notification')}
                  data-wf-notify-remove={row.rowKey}
                  onClick={() => handleRemoveRow(row.rowKey)}
                >
                  ×
                </button>
              )}
            </div>

            <div className="wf-notify-row">
              <span className="wf-notify-lbl">{L('時機', 'When')}</span>
              <div className="wf-notify-evs">
                {EVENT_ORDER.map(ev => {
                  const active = row.events.includes(ev);
                  const disabled = !canManage || (isDecision && ev === 'back');
                  return (
                    <button
                      key={ev}
                      type="button"
                      className={`wf-ev-pill${active ? ' on' : ''}`}
                      aria-pressed={active}
                      disabled={disabled}
                      data-wf-notify-ev={ev}
                      onClick={() => handleToggleEvent(row.rowKey, ev)}
                    >
                      {hookEventLabel(ev, isDecision)}
                    </button>
                  );
                })}
              </div>
            </div>

            {eventHintRow === row.rowKey && (
              <p className="wf-notify-note warn" role="status">
                {L(
                  '至少要選一個時機；不需要這條請按右上角移除。',
                  'Keep at least one event, or remove this rule.',
                )}
              </p>
            )}
            {isJustCreated && (
              <p className="wf-notify-note ok" data-wf-notify-created="">
                {L(
                  '已帶入剛建好的連線，預設「做完」。按存流程才生效。',
                  'Added the new connection (default: Done). Save the workflow to apply.',
                )}
              </p>
            )}
            {isPausedConn && (
              <p className="wf-notify-note warn" data-wf-notify-paused="">
                {L(
                  '這條連線現在暫停，通知不會送。到「連線與腳本」打開它。',
                  'This connection is paused and will not send. Enable it under Connections & scripts.',
                )}
              </p>
            )}
            {isDeletedConn && (
              <p className="wf-notify-note danger" data-wf-notify-deleted="">
                {L(
                  '這條連線已被刪除，這則通知不會送。請換一條，或移除。',
                  'This connection was deleted and will not send. Pick another or remove it.',
                )}
              </p>
            )}
          </div>
        );
      })}

      {draftOpen && canManage && (
        <div className="wf-notify-card wf-notify-draft" data-testid="wf-notify-draft">
          <div className="wf-notify-row">
            <span className="wf-notify-lbl">{L('送給', 'To')}</span>
            <div className="wf-notify-sel">
              <Select
                label={L('送給', 'To')}
                testId="wf-notify-pick"
                value=""
                options={draftOptions}
                onChange={v => handleSelectTarget(null, v)}
              />
            </div>
            <button
              type="button"
              className="ic wf-notify-rm"
              aria-label={L('取消新增', 'Cancel')}
              onClick={() => setDraftOpen(false)}
            >
              ×
            </button>
          </div>
          {notifyConns.length === 0 && (
            <p className="muted small" data-testid="wf-notify-no-conn">
              {L(
                '這個專案還沒有連線。要送到 Discord、Slack 這類地方，先新增一條。',
                'This project has no connection yet. To send to Discord or Slack, add one first.',
              )}
            </p>
          )}
        </div>
      )}

      {isDecision && rows.length > 0 && (
        <p className="wf-notify-note warn" data-testid="wf-notify-decision-hint">
          {L(
            '決策點沒有「做完」和「被退回」：改成「決定後」（有人選了答案）。通知內容會寫出選了哪一項。',
            'Decisions replace "Done" with "Decided" and have no "Sent back". The notification includes the chosen option.',
          )}
        </p>
      )}

      {step.approval?.required && rows.some(r => r.events.includes('done')) && (
        <p className="wf-notify-note warn" data-testid="wf-notify-approval-hint">
          {L(
            `「${step.name}」要人按同意才算做完：通知在同意之後才送。`,
            `"${step.name}" requires approval to finish; the notification sends after approval.`,
          )}
        </p>
      )}

      {!draftOpen && (
        <button
          type="button"
          className="wf-notify-add"
          disabled={!canManage || atLimit}
          data-testid="wf-notify-add"
          onClick={() => setDraftOpen(true)}
        >
          {L('＋ 加一條通知', '+ Add a notification')}
        </button>
      )}

      {rows.length === 0 && !draftOpen && (
        <p className="muted small">{L('還沒有通知。', 'No notifications yet.')}</p>
      )}

      {!canManage && (
        <p className="wf-notify-note warn" data-testid="wf-notify-readonly">
          {L(
            '只有專案管理員能改通知；你可以看。',
            'Only project admins can change notifications; you can view them.',
          )}
        </p>
      )}

      {dialogOpen && data && (
        <ConnectionDialog
          base={base}
          data={data}
          flows={[]}
          forStep={{ name: step.name, mode: 'notify' }}
          onClose={() => {
            setDialogOpen(false);
            setDialogReplaceKey(null);
          }}
          onSaved={handleConnectionCreated}
        />
      )}
    </section>
  );
}
