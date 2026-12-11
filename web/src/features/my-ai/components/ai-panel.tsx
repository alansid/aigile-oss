// 展開後的「接入／技能／設定」
import { useId, type KeyboardEvent } from 'react';
import { L, t } from '../../../shared/i18n';
import { taipeiDate } from '../../../shared/ui/grant-dates';
import { CloudPanel } from './cloud-panel';
import type { MyProjects } from '../../../shared/permissions/projects';
import { SkillsTab } from './skills-tab';
import { stamp } from '../when';
import { ConnectTab, type ConnectFocus } from './connect-tab';
import type { Tools } from '../use-tools';
import type { MyAiItem } from '../types';

export type Tab = 'conn' | 'cloud' | 'skills' | 'set';

const FIELDS = [
  ['duties', '主要職責'],
  ['style', '溝通風格'],
  ['autonomy', '可自主處理的事項'],
  ['mustConfirm', '必須確認的事項'],
  ['handoff', '完成與交接條件'],
] as const;

function GrantsBlock({ ai, onAct }: { ai: MyAiItem; onAct: (act: string) => void }) {
  const g = ai.grants ?? { items: [] };
  const until = g.until ? taipeiDate(Date.parse(g.until)) : '';
  return (
    <div className={ai.grantable ? 'ai-grants' : 'ai-grants off'}>
      <div className="ai-grants-head">
        <b>{t('長期授權')}</b>
        {ai.status === 'active' && ai.grantable && (
          <button className="btn small" type="button" onClick={() => onAct('grants')}>
            {t('設定')}
          </button>
        )}
      </div>
      {!ai.grantable ? (
        <p className="muted small">{t('部署、遷移、git 一律每次在本機問，不開放長期授權。')}</p>
      ) : g.items.length ? (
        <p className="small">
          {g.items.map(i => t(i.label)).join(L('、', ', '))}
          <span className="muted">
            {until ? L(`（到 ${until}）`, ` (until ${until})`) : L('（不限期）', ' (no expiry)')}
          </span>
        </p>
      ) : (
        <p className="muted small">{t('沒有。部署、遷移、git 都每次在本機問你。')}</p>
      )}
    </div>
  );
}

function Settings({ ai, onAct }: { ai: MyAiItem; onAct: (act: string) => void }) {
  return (
    <>
      <dl className="ma-dl">
        {FIELDS.map(([key, label]) => (
          <div key={key} className="ma-dl-pair">
            <dt>{t(label)}</dt>
            <dd>{ai[key]}</dd>
          </div>
        ))}
      </dl>
      <GrantsBlock ai={ai} onAct={onAct} />
      <div className="row">
        <button className="btn small" type="button" onClick={() => onAct('edit')}>
          {t('編輯')}
        </button>
        <span className="muted small">
          #{ai.shortCode} · {t(`版本 v${ai.version} · 更新 ${ai.updatedAt ? stamp(ai.updatedAt) : ''}`)}
        </span>
      </div>
    </>
  );
}

export function AiPanel(props: Props) {
  const { ai, tab, tools, off, now, focus, projects, onTab, onClose, onAct } = props;
  const all: [Tab, string][] = ai.cloud
    ? [
        ['cloud', t('雲端')],
        ['set', t('設定')],
      ]
    : [
        ['conn', t('接入')],
        ['skills', t('技能')],
        ['set', t('設定')],
      ];
  const tabs = all.filter(([k]) => ai.status === 'active' || k === 'set');
  const current = tabs.some(([k]) => k === tab) ? tab : tabs[0]![0];
  const id = useId();
  const tabId = (key: Tab) => `${id}-tab-${key}`;
  const panelId = (key: Tab) => `${id}-panel-${key}`;
  function onTabKey(event: KeyboardEvent<HTMLButtonElement>, key: Tab) {
    const index = tabs.findIndex(([k]) => k === key);
    const next = {
      ArrowRight: (index + 1) % tabs.length,
      ArrowLeft: (index + tabs.length - 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    const nextKey = tabs[next][0];
    onTab(nextKey);
    document.getElementById(tabId(nextKey))?.focus();
  }
  return (
    <div className="ma-panel" data-testid="ai-panel">
      <div className="ma-ptop">
        <b className="ma-ptitle">{ai.name}</b>
        <button
          type="button"
          className="btn icon modal-x"
          aria-label={t('收合')}
          title={t('收合')}
          onClick={onClose}
        >
          ×
        </button>
      </div>
      <div className="ma-tabs" role="tablist" aria-label={ai.name}>
        {tabs.map(([k, label]) => (
          <button
            key={k}
            type="button"
            role="tab"
            data-testid={`ai-tab-${k}`}
            data-act="tab"
            data-tab={k}
            id={tabId(k)}
            aria-controls={panelId(k)}
            aria-selected={k === current}
            tabIndex={k === current ? 0 : -1}
            onKeyDown={event => onTabKey(event, k)}
            onClick={() => onTab(k)}
          >
            {label}
          </button>
        ))}
      </div>
      {tabs.map(([key]) => (
        <div
          key={key}
          id={panelId(key)}
          role="tabpanel"
          aria-labelledby={tabId(key)}
          tabIndex={key === current ? 0 : -1}
          hidden={key !== current}
        >
          {key === current &&
            (key === 'conn' ? (
              <ConnectTab ai={ai} tools={tools} off={off} now={now} focus={focus} onAct={onAct} />
            ) : key === 'skills' ? (
              <SkillsTab
                ai={ai}
                projects={projects.mine}
                projectName={projects.name}
                onSync={() => onAct('skill-sync')}
              />
            ) : key === 'cloud' ? (
              <CloudPanel
                ai={ai}
                onAct={onAct}
                onModels={
                  projects.isAdmin || projects.leads.includes(ai.projects?.[0] ?? '')
                    ? () => onAct('models')
                    : undefined
                }
              />
            ) : (
              <Settings ai={ai} onAct={onAct} />
            ))}
        </div>
      ))}
    </div>
  );
}
interface Props {
  ai: MyAiItem;
  tab: Tab;
  tools: Tools;
  off: Set<string>;
  now: number;
  focus: ConnectFocus | undefined;
  projects: MyProjects;
  onAct: (act: string) => void;
  onTab: (tab: Tab) => void;
  onClose: () => void;
}
