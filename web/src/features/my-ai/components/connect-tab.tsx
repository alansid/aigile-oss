// 「接入」分頁。還沒接上：第 1 步選工具、第 2 步兩種接法；接好了：先看現況，其他收起來
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { L, t } from '../../../shared/i18n';
import { Select } from '../../../shared/ui/select';
import { canRun, isConnected } from '../ai-state';
import { CONVO_HINT, CONVO_LABELS, CONVO_OPTIONS, TIPS } from '../connect-text';
import { autoWake, connectOptions, hasLine, setConnectOptions } from '../onboarding';
import { rowContext } from '../row-context';
import { aiRow } from '../row-state';
import { AI_TOOLS, toolName } from '../tools';
import type { Tools } from '../use-tools';
import type { MyAiItem } from '../types';
import { StartShellPicker } from './start-shell-picker';

/** 從列上或選單指定要看哪一張接法；nonce 每按一次加一 */
export interface ConnectFocus {
  way: 'run' | 'line';
  nonce: number;
}
interface Props {
  ai: MyAiItem;
  tools: Tools;
  off: Set<string>;
  now: number;
  focus: ConnectFocus | undefined;
  onAct: (act: string) => void;
}

function ToolStep({ ai, tools, off, ask }: Pick<Props, 'ai' | 'tools' | 'off'> & { ask: boolean }) {
  const tool = tools.of(ai);
  return (
    <>
      {ask && !tool && (
        <p className="ma-tool-ask" role="status">
          {t('第一次複製前先選工具：你的 AI 用哪一個？')}
        </p>
      )}
      <div className="ma-f ma-step">
        <b>{t('第 1 步：這隻 AI 用哪個工具？')}</b>
        <span className="ma-tool" role="group" aria-label={t('這隻 AI 用的工具')}>
          {AI_TOOLS.filter(([v]) => !off.has(v)).map(([v, label]) => (
            <button
              key={v}
              type="button"
              data-testid={`ai-tool-${v}`}
              aria-pressed={tool === v}
              onClick={() => tools.set(ai, v)}
            >
              {t(label)}
            </button>
          ))}
        </span>
      </div>
      <p className="ma-hint">
        {off.has('other')
          ? t('選了會記住，下次不用再選。')
          : t('選了會記住，下次不用再選。opencode 等其他工具選「其他」；Codex 版會多幾行「怎麼開網路」。')}
      </p>
    </>
  );
}

const Fold = ({ title, open, children }: { title: string; open?: boolean; children: ReactNode }) => (
  <details className="ui-fold ma-fold" open={open || undefined}>
    <summary>{title}</summary>
    <div className="ma-fold-in">{children}</div>
  </details>
);

function steps(tool: string) {
  if (!hasLine(tool))
    return [
      t('先打開你的 AI，開一個新的對話。資料夾選這隻 AI 要工作的地方。'),
      t('按「複製接入文字」，整段貼進那個對話送出。'),
      t('AI 會照文字做完設定並簽到。它說「已簽到」，這頁會變成「在線」。'),
    ];
  return [
    t('打開終端機，切到這隻 AI 要工作的資料夾。'),
    t('按「複製一行啟動」，貼到終端機，按 Enter。'),
    L(
      `${toolName(tool)} 開起來做接入，這裡變成「在線」。`,
      `${toolName(tool)} opens and connects. This page turns "Online".`,
    ),
  ];
}

function LineCard({ tool, run, onAct }: { tool: string; run: boolean; onAct: Props['onAct'] }) {
  const line = hasLine(tool);
  return (
    <section className="ma-way" data-way="line">
      <div className="ma-way-h">
        <b>{t(line ? '自己貼一行' : '貼進 AI 對話')}</b>
      </div>
      <p className="ma-way-p">
        {t(
          line
            ? '打開終端機，切到資料夾，貼一行。適合不想裝啟動器、或用 Copilot／其他工具。'
            : '把接入文字貼進你的 AI 對話，它會自己接好',
        )}
      </p>
      <ol className="ma-steps">
        {steps(tool).map(s => (
          <li key={s}>{s}</li>
        ))}
      </ol>
      {line && <StartShellPicker />}
      <span className="ma-btns">
        <button
          className={run ? 'btn' : 'btn primary'}
          type="button"
          data-testid={`ai-copy-${line ? 'start' : 'short'}`}
          onClick={() => onAct(line ? 'start' : 'short')}
        >
          {t(line ? '複製一行啟動' : '複製接入文字')}
        </button>
      </span>
      <span className="ma-small">
        {t(
          line
            ? '這一行只給這隻 AI 用，不要貼到群組或截圖給別人。'
            : '這段文字只給這隻 AI 用，不要貼到群組。',
        )}
      </span>
      {TIPS[tool] && (
        <Fold title={t('第一次貼、或卡住了？')}>
          {TIPS[tool].map(tip => (
            <p key={tip} className="ma-hint">
              {t(tip)}
            </p>
          ))}
        </Fold>
      )}
    </section>
  );
}

function RunCard({ onAct }: { onAct: Props['onAct'] }) {
  return (
    <section className="ma-way rec" data-way="run">
      <div className="ma-way-h">
        <b>{t('在電腦上跑')}</b>
        <span className="pill-tag blue">{L('建議', 'Recommended')}</span>
      </div>
      <p className="ma-way-p">{t('電腦上裝一次啟動器，選資料夾，之後在這裡按一下就能開。')}</p>
      <span className="ma-btns">
        <button className="btn primary" type="button" onClick={() => onAct('local-change')}>
          {t('在電腦上跑…')}
        </button>
      </span>
      <span className="ma-small">{t('第一次會帶你裝啟動器（約 1 分鐘）')}</span>
    </section>
  );
}

function ran(since: string, now: number) {
  const m = Math.max(0, Math.floor((now - Date.parse(since)) / 60000));
  if (m < 60) return L(`開了 ${m} 分鐘`, `open ${m} min`);
  if (m < 2880) return L(`開了 ${Math.floor(m / 60)} 小時`, `open ${Math.floor(m / 60)} h`);
  return L(`開了 ${Math.floor(m / 1440)} 天`, `open ${Math.floor(m / 1440)} d`);
}

/** 接好之後的現況列 */
function Now({ ai, tools, now, run, onAct }: Omit<Props, 'off' | 'focus'> & { run: boolean }) {
  const l = ai.launcher ?? {};
  const row = aiRow(ai, rowContext(ai, tools, now));
  const tool = toolName(l.registered ? l.tool : tools.of(ai));
  const where = l.window?.online
    ? L(`在「${l.launcherName}」${l.folder} 跑`, `running on "${l.launcherName}" ${l.folder}`)
    : L(`「${l.launcherName}」${l.folder}`, `"${l.launcherName}" ${l.folder}`);
  const bits = [tool && L(`用 ${tool}`, `uses ${tool}`), l.registered && where].filter(Boolean);
  const [main, extra] = l.running
    ? [t('平台幫你開的（在電腦上跑）'), l.runningSince ? ` · ${ran(l.runningSince, now)}` : '']
    : [t(l.registered ? '現在沒有平台開的視窗。' : '你自己接上的，不是平台開的視窗。'), ''];
  const change = run && l.registered;
  return (
    <div className={row.dot === 'on' ? 'ma-now on' : 'ma-now'} role="group" aria-label={t('現況')}>
      <div className="ma-now-tx">
        <b>
          <span className="dot" aria-hidden="true" />
          <span>{row.text}</span>
          {!!bits.length && ` · ${bits.join(' · ')}`}
        </b>
        <span className="ma-small">
          <span>{main}</span>
          {extra}
        </span>
      </div>
      {(row.btn || change) && (
        <div className="ma-now-btns">
          {row.btn && (
            <button
              className={row.btn[0] === 'force-stop' ? 'btn small danger-outline' : 'btn small'}
              type="button"
              onClick={() => onAct(row.btn![0])}
            >
              {row.btn[1]}
            </button>
          )}
          {change && (
            <button className="btn small" type="button" onClick={() => onAct('local-change')}>
              {t('換電腦或資料夾…')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function Again({ line }: { line: boolean }) {
  const items = line
    ? [
        ['重開機、關掉終端機後：', '到同一個資料夾，貼同一行就接回，不用重新複製。'],
        [
          'Token 重發後、或 Token 過期：',
          '舊的那行就不能用了。先按「重發 Token」，再按「複製一行啟動」，貼到同一個資料夾。',
        ],
      ]
    : [
        [
          '重開機、Token 重發後：',
          '重新按「複製接入文字」，貼進 AI 對話（新開或原本的都可以）。AI 會讀到自己的工作記憶，接著原本的工作做，不會重新簽到。',
        ],
      ];
  return (
    <div className="ma-again">
      <ul>
        {items.map(([k, v]) => (
          <li key={k}>
            <b>{t(k!)}</b>
            {t(v!)}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Advanced({ ai, tool, onAct }: { ai: MyAiItem; tool: string; onAct: Props['onAct'] }) {
  const [options, setOptions] = useState(() => connectOptions(ai.participantId));
  const change = (next: typeof options) => {
    setConnectOptions(ai.participantId, next);
    setOptions(next);
  };
  return (
    <details className="ui-fold ma-adv">
      <summary>{t('進階')}</summary>
      <div className="ma-fold-in">
        {autoWake(tool) && (
          <>
            <label className="ma-f">
              <b>{t('對話接續')}</b>
              <Select
                label={t('對話接續')}
                value={options.convo}
                options={CONVO_OPTIONS.map(([value]) => ({ value, label: CONVO_LABELS[value]! }))}
                onChange={convo => change({ ...options, convo })}
              />
            </label>
            <p className="ma-hint">{t(CONVO_HINT[options.convo]!)}</p>
            <label className="ma-f">
              <b>{t('自動待命')}</b>
              <span className="check small">
                <input
                  type="checkbox"
                  checked={options.auto}
                  onChange={e => change({ ...options, auto: e.target.checked })}
                />{' '}
                {t('簽到後自己啟動 watcher＋等待腳本')}
              </span>
            </label>
          </>
        )}
        <div className="ma-f">
          <b>{t('複製')}</b>
          <span className="ma-btns">
            {hasLine(tool) && (
              <button className="btn" type="button" onClick={() => onAct('short')}>
                {t('複製接入文字')}
              </button>
            )}
            <button className="btn" type="button" onClick={() => onAct('copy')}>
              {t('複製完整版')}
            </button>
          </span>
        </div>
        <p className="ma-hint">
          {t(
            '接入文字很短、不含 Token：AI 會用一次性連結自己下載完整設定（15 分鐘內、只能讀一次），讀的那一刻拿到新 Token。第一次接入、Token 重發後重新接上都用它。AI 連不上網路時才用完整版（約 5,000 字，附一組新 Token）。',
          )}
        </p>
        <p className="ma-hint">
          {t(
            '上面的選項會寫進你接下來複製的那份設定。接入設定與 Token 都是這隻 AI 的存取憑證，只貼到自己的 AI 對話。',
          )}{' '}
          <a href="/api/docs/ai-integration" target="_blank" rel="noopener">
            {t('規格（規則版）')}
          </a>
          {' · '}
          <a href="/api/docs/api-reference" target="_blank" rel="noopener">
            {t('API 參考')}
          </a>
        </p>
      </div>
    </details>
  );
}

export function ConnectTab({ ai, tools, off, now, focus, onAct }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const tool = tools.of(ai);
  const closed = tools.closed(ai);
  const line = hasLine(tool);
  const run = canRun(ai, tool);
  const connected = isConnected(ai);

  useEffect(() => {
    if (!focus) return;
    const way = box.current?.querySelector(`.ma-way[data-way="${focus.way}"]`);
    (way ?? box.current)?.scrollIntoView({ block: 'nearest' });
    box.current
      ?.querySelector<HTMLElement>(
        way ? `.ma-way[data-way="${focus.way}"] .ma-btns button` : '.ma-tool button',
      )
      ?.focus({ preventScroll: true });
  }, [focus]);

  const toolStep = <ToolStep ai={ai} tools={tools} off={off} ask={focus?.way === 'line'} />;
  const wait = <p className="ma-small ma-wait">{t('選好工具，這裡會告訴你怎麼接')}</p>;
  const advanced = tool && <Advanced ai={ai} tool={tool} onAct={onAct} />;
  const ways = (title: string, withRun: boolean) => (
    <div className="ma-f ma-step">
      <b>{t(title)}</b>
      <div className="ma-ways">
        {withRun && <RunCard onAct={onAct} />}
        {tool && <LineCard tool={tool} run={run} onAct={onAct} />}
      </div>
    </div>
  );

  return (
    <div ref={box} className="ma-connect">
      {closed && (
        <p className="notice ma-tool-off" role="status">
          {t(
            `這個工具（${toolName(closed)}）已被管理員關閉，重新接入請改用其他工具。已經接好的照常運作，不用動。`,
          )}
        </p>
      )}
      {!connected ? (
        <>
          {toolStep}
          {tool ? (
            <>
              {ways(run ? '第 2 步：選一種接法' : '第 2 步：照這幾步接上', run)}
              {advanced}
            </>
          ) : (
            wait
          )}
        </>
      ) : (
        <>
          <Now ai={ai} tools={tools} now={now} run={run} onAct={onAct} />
          <Fold
            key={focus?.way === 'line' ? focus.nonce : 'line'}
            open={focus?.way === 'line'}
            title={t(
              run
                ? '別的接法：自己在終端機貼一行'
                : line
                  ? '重新接上：自己在終端機貼一行'
                  : '重新接上：把接入文字貼進 AI 對話',
            )}
          >
            {toolStep}
            {tool ? ways('第 2 步：照這幾步接上', false) : wait}
          </Fold>
          {tool && (
            <Fold title={t('之後要再接上（重開機、Token 重發）')}>
              <Again line={line} />
            </Fold>
          )}
          {advanced}
        </>
      )}
    </div>
  );
}
