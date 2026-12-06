// 連線清單：第一次給四張起手卡；有連線後一列一條（什麼時候用、狀態、開關）
import { L } from '../../../../shared/i18n';
import { Select } from '../../../../shared/ui/select';
import { presets, type PresetKey } from './connection-form';
import { BoltIcon, ChatIcon, GearIcon, LinkIcon, SendIcon } from './icons';
import { kindText, statusOf, usesOf } from './labels';
import type { FailTo, FlowAutomationResponse, FlowConnection, UsageFlow } from './types';

const PRESET_ICONS = { chat: ChatIcon, tool: BoltIcon, act: SendIcon, custom: GearIcon };

interface Props {
  data: FlowAutomationResponse;
  flows: UsageFlow[];
  people: Array<{ id: string; name: string }>;
  selected: string | null;
  busy: boolean;
  onSelect: (id: string) => void;
  onToggle: (conn: FlowConnection) => void;
  onUpgrade: (conn: FlowConnection) => void;
  onPreset: (preset: PresetKey) => void;
  onScripts: () => void;
  onResume: () => void;
  onFailTo: (to: FailTo | null) => void;
}

export function ConnectionList(props: Props) {
  const { data } = props;
  const can = data.canManage;
  if (!data.connections.length) {
    if (!can) return <p className="fa-empty">{L('管理員還沒接任何連線。', 'No connections yet.')}</p>;
    return <FirstConnection onPreset={props.onPreset} onScripts={props.onScripts} />;
  }
  return (
    <>
      {!data.on && (
        <div className="fa-paused" role="status">
          <b>{L('全部暫停中', 'All paused')}</b>
          <span>
            {L(
              '通知不會送；自動步驟會直接改找人處理。',
              'Nothing is sent; automatic steps go straight to a person.',
            )}
          </span>
          {can && (
            <button type="button" className="btn small" data-fa="resume" onClick={props.onResume}>
              {L('恢復', 'Resume')}
            </button>
          )}
        </div>
      )}
      <div className={`fa-list-h${can ? '' : ' ro'}`}>
        <span>{L('連線', 'Connection')}</span>
        <span>{L('什麼時候用', 'Used when')}</span>
        <span>{L('狀態', 'Status')}</span>
        {can && <span />}
      </div>
      <ul className={`fa-list${can ? '' : ' ro'}`}>
        {data.connections.map(c => (
          <Row key={c.id} {...props} conn={c} />
        ))}
      </ul>
      {can && <FailTarget {...props} />}
    </>
  );
}

function FirstConnection({ onPreset, onScripts }: Pick<Props, 'onPreset' | 'onScripts'>) {
  return (
    <section className="fa-empty-start">
      <h3>{L('想把流程接到哪裡？', 'Where should the flow connect?')}</h3>
      <div className="fa-presets" data-testid="flow-conn-presets">
        {Object.entries(presets()).map(([key, p]) => {
          const Icon = PRESET_ICONS[key as PresetKey];
          return (
            <button
              key={key}
              type="button"
              className="fa-preset"
              data-fa-preset={key}
              onClick={() => onPreset(key as PresetKey)}
            >
              <span className="fa-ic">
                <Icon />
              </span>
              <b>{p.name}</b>
              <span className="muted small">{p.note}</span>
            </button>
          );
        })}
      </div>
      <p className="muted small">
        <button type="button" className="linklike" onClick={onScripts}>
          {L('要在某台電腦跑腳本？看怎麼登記', 'Run a script on a computer? See how to register it')}
        </button>
      </p>
      <p className="fa-nothing">{L('現在什麼都不會送到外面。', 'Nothing is sent outside right now.')}</p>
    </section>
  );
}

function Row(props: Props & { conn: FlowConnection }) {
  const { conn: c, data, flows, selected, busy } = props;
  const can = data.canManage;
  const st = statusOf(c, can);
  const uses = usesOf(c, flows);
  return (
    <li
      className={`fa-row${st.cls === 'fail' ? ' fail' : ''}${selected === c.id ? ' sel' : ''}`}
      data-fa-conn={c.id}
      data-testid={`flow-conn-${c.id}`}
      tabIndex={0}
      role="button"
      aria-label={c.name}
      onClick={() => props.onSelect(c.id)}
      onKeyDown={e => {
        if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
        e.preventDefault();
        props.onSelect(c.id);
      }}
    >
      <div className="fa-main">
        <span className="fa-ic">{c.kind === 'act' ? <SendIcon /> : <LinkIcon />}</span>
        <div>
          <b data-nt="">{c.name}</b>
          {c.insecure && can && <span className="pill-tag yellow"> http</span>}
          {c.templateUpdated && (
            <button
              type="button"
              className="linklike fa-template-update"
              data-fa-upgrade={c.id}
              onClick={e => {
                e.stopPropagation();
                props.onUpgrade(c);
              }}
            >
              {L('範本有新版', 'Template update')}
            </button>
          )}
          <div className="muted small">
            {kindText(c)}
            {c.host && (
              <>
                {' · '}
                <span data-nt="">{c.host}</span>
              </>
            )}
            {c.template && ` · ${c.template.name}`}
          </div>
        </div>
      </div>
      <div className="fa-uses">
        {uses.length ? (
          <>
            {uses.slice(0, 3).map((u, i) => (
              <span key={i} className="fa-chip" title={u.full} data-nt="">
                {u.short}
              </span>
            ))}
            {uses.length > 3 && <span className="fa-chip more">+{uses.length - 3}</span>}
          </>
        ) : (
          <span className="muted small">{L('還沒用', 'Not used')}</span>
        )}
      </div>
      <div className={`fa-st ${st.cls}`}>
        <span>{st.main}</span>
        {st.sub && (
          <span className="muted small" data-nt="">
            {st.sub}
          </span>
        )}
      </div>
      {can && (
        <div className="fa-swc">
          <button
            type="button"
            className="switch"
            role="switch"
            data-fa-on={c.id}
            aria-checked={!!c.enabled}
            aria-label={L('打開這條連線', 'Connection on')}
            disabled={busy}
            onClick={e => {
              e.stopPropagation();
              props.onToggle(c);
            }}
          >
            <span />
          </button>
        </div>
      )}
    </li>
  );
}

/** 送不出去或卡住時通知誰 */
function FailTarget({ data, people, busy, onFailTo }: Props) {
  const to = data.failTo;
  const now = to ? to.kind + (to.id ? `:${to.id}` : '') : '';
  const options = [
    { value: '', label: L('不另外通知', 'Nobody extra') },
    { value: 'group', label: L('專案群組', 'Project group') },
    ...people.map(p => ({ value: `person:${p.id}`, label: p.name })),
    ...data.connections.map(c => ({ value: `conn:${c.id}`, label: c.name })),
  ].map(o => ({ ...o, keep: true }));
  if (!options.some(o => o.value === now))
    options.push({ value: now, label: L('（已離開）', '(no longer here)'), keep: true });
  const label = L('送不出去或卡住時，通知', 'When sending fails or a step is stuck, tell');
  function pick(v: string) {
    if (!v) return onFailTo(null);
    const i = v.indexOf(':');
    if (i < 0) return onFailTo({ kind: v as FailTo['kind'] });
    onFailTo({ kind: v.slice(0, i) as FailTo['kind'], id: v.slice(i + 1) });
  }
  return (
    <p className="fa-failto">
      <label>
        {label}{' '}
        <Select
          label={label}
          testId="fa-fail"
          disabled={busy}
          value={now}
          options={options}
          onChange={pick}
        />
      </label>
    </p>
  );
}
