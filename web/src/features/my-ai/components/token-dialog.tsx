// 建立、重發後：Token 只有這時看得到。重發後分「自動啟動」「手動接上」兩塊
import type { ReactNode } from 'react';
import { L, t } from '../../../shared/i18n';
import { copyText } from '../../../shared/ui/copy';
import { Modal } from '../../../shared/ui/modal';
import { toast } from '../../../shared/ui/toast';
import { failRow } from '../fail-row';
import { copyShort, markCopied } from '../onboarding';
import { AI_TOOLS, LAUNCHER_CLI, toolName } from '../tools';
import type { MyAiItem } from '../types';
import { useTokenLaunch } from '../use-token-launch';
import type { Tools } from '../use-tools';
import { when } from '../when';
import { CommandLine } from './command-line';

export interface IssuedToken {
  id: string;
  name: string;
  token: string;
  expiresAt?: string;
  /** 剛建好的 AI（不是重發） */
  created?: boolean;
}
interface Props {
  issued: IssuedToken;
  /** 清單裡的那隻（剛建好、清單還沒回來時沒有） */
  ai: MyAiItem | undefined;
  tools: Tools;
  off: Set<string>;
  owner: string;
  onClose: () => void;
  /** 還沒登記啟動器：改開「在電腦上跑」（裡面有配對指令） */
  onSetup: (ai: MyAiItem) => void;
}
type Launch = ReturnType<typeof useTokenLaunch>;

export function TokenDialog({ issued, ai, tools, off, owner, onClose, onSetup }: Props) {
  const tool = ai ? tools.of(ai) : '';
  const auto = !issued.created && !!ai && !ai.cloud;
  const launch = useTokenLaunch(issued.id, auto);
  const phase = auto ? launch.phase : 'idle';
  const sending = phase === 'sending';
  const done = phase === 'done';
  const failed = phase === 'failed';
  const autoMain = auto && !failed && (launch.way === 'ready' || launch.way === 'running');

  const copyToken = async () =>
    toast((await copyText(issued.token)) ? t('已複製 Token') : t('複製失敗，請手動複製'));
  const copyConnect = async () => {
    if (!ai || !tool) return;
    try {
      toast(await copyShort(ai, owner, tool));
      markCopied(ai.participantId);
    } catch (e) {
      toast((e as Error).message);
    }
  };

  const tokenButton = (
    <button className="btn" type="button" data-testid="token-copy" onClick={() => void copyToken()}>
      {t('只複製 Token')}
    </button>
  );
  const connectButton = (primary: boolean) => (
    <button
      className={primary ? 'btn primary' : 'btn'}
      type="button"
      data-testid="token-short"
      disabled={!tool || sending}
      onClick={() => void copyConnect()}
    >
      {tool ? t(`複製接入文字（${toolName(tool)}）`) : t('複製接入文字')}
    </button>
  );
  const chooser = ai && !tool && (
    <div className="tok-tool">
      <p className="ma-tool-ask" role="status">
        {t('第一次複製前先選工具：你的 AI 用哪一個？')}
      </p>
      <span className="ma-tool" role="group" aria-label={t('這隻 AI 用的工具')}>
        {AI_TOOLS.filter(([v]) => !off.has(v)).map(([v, label]) => (
          <button key={v} type="button" aria-pressed="false" onClick={() => tools.set(ai, v)}>
            {t(label)}
          </button>
        ))}
      </span>
    </div>
  );

  const foot = issued.created ? (
    <>
      {tokenButton}
      {connectButton(true)}
    </>
  ) : done ? (
    <button className="btn primary" type="button" data-testid="token-done" onClick={onClose}>
      {L('完成', 'Done')}
    </button>
  ) : sending ? (
    <small className="notice" role="status">
      {L(
        '電腦沒回應會改成失敗，到時還能再試或手動接上。',
        'If the computer does not respond this turns into a failure, and you can retry or connect manually.',
      )}
    </small>
  ) : failed && launch.claimed ? null : (
    <>
      {tokenButton}
      <small className="notice">
        {L(
          'AI 還記得設定、只要換 Token 時才用',
          'Only if the AI still has its setup and just needs the token',
        )}
      </small>
    </>
  );

  return (
    <Modal
      title={t(issued.created ? '已建立 AI' : '已重發 Token')}
      size="narrow"
      // 送出中先不給關：失敗時還要在這裡再試或改手動
      onClose={sending ? () => {} : onClose}
      contentProps={sending ? { 'data-busy': '' } : undefined}
      footClass={issued.created || done ? '' : 'tok-foot'}
      foot={foot}
    >
      {sending ? (
        <p>
          {L(
            `正在「${launch.computer}」換上新 Token…請先不要關掉這個視窗。`,
            `Switching the token on "${launch.computer}"… keep this window open.`,
          )}
        </p>
      ) : done ? (
        <p className="tok-ok" role="status" data-testid="token-launched">
          <b>{L('已換好，視窗開了。', 'Token replaced and window opened.')}</b>{' '}
          {L(
            `「${launch.computer}」上的 Token 已是新的，AI 連上後這一列會變「在線」。上面那組不需要了，可以直接關掉。`,
            `"${launch.computer}" now has a new token; the row turns online once the AI connects. You can close this window.`,
          )}
        </p>
      ) : failed ? (
        ai && <Failure launch={launch} ai={ai} />
      ) : (
        <p>
          {issued.created
            ? t(`已建立 ${issued.name}。`)
            : L(`${issued.name} 的舊 Token 已立即失效。`, `The old token of ${issued.name} no longer works.`)}
          {issued.expiresAt && (
            <>
              {t('新 Token 到期：')}
              <b>{when(issued.expiresAt)}</b>
            </>
          )}
        </p>
      )}
      {!sending && !done && !(failed && launch.claimed) && (
        <p className="warn-box">
          {t('Token 只有現在看得到：平台不保存原文，關掉這個視窗後要再複製就得重發。')}
        </p>
      )}
      {issued.created ? (
        <>
          <p className="notice">
            {t('接上你的 AI：按「複製接入文字」，整段貼到你開 AI 的那個視窗，它會自己接入。')}
            <span>
              {t('AI 讀連結時會再拿一組新 Token；AI 還記得設定、只要換 Token 時，才用「只複製 Token」。')}
            </span>
          </p>
          {chooser}
        </>
      ) : (
        <>
          {auto && <AutoWay launch={launch} ai={ai} onClose={onClose} onSetup={onSetup} />}
          {!done && (
            <section className="tok-way" data-testid="token-manual" data-main={autoMain ? undefined : ''}>
              <h3>
                {L('手動接上', 'Connect manually')}
                {failed && <span>{L('改用這個', 'Use this instead')}</span>}
              </h3>
              <p className="notice">
                {L(
                  '複製接入文字，整段貼到你開 AI 的那個視窗。AI 會讀到自己的工作記憶，接著原本的工作做，不重新簽到。',
                  'Copy the setup text and paste all of it into your AI window. It reads its work memory and carries on without checking in again.',
                )}
              </p>
              {chooser}
              {connectButton(!autoMain && !sending)}
            </section>
          )}
        </>
      )}
    </Modal>
  );
}

function Failure({ launch, ai }: { launch: Launch; ai: MyAiItem }) {
  const why = failRow(
    { ...ai, launcher: { launcherName: launch.computer, folder: launch.folder, tool: launch.tool } },
    launch.failure,
    { now: 0, L, when, tool: launch.tool, closedTool: '', copiedAt: 0 },
  );
  return (
    <div className="warn-box red" role="alert" data-testid="token-failed">
      <b>{L('沒有換成功', 'Not replaced')}</b> {[why.text, why.sub].filter(Boolean).join(' · ')}
      <br />
      {launch.claimed
        ? L(
            '新 Token 已送到那台電腦後視窗就關了，上面那組也失效了；用下面的方式再接一次。',
            'The window closed after receiving a new token, so the token shown before no longer works. Connect again below.',
          )
        : L(
            '那台電腦上存的還是舊 Token，AI 現在連不上。',
            'That computer still has the old token, so the AI cannot connect yet.',
          )}
    </div>
  );
}

function Steps({ launch }: { launch: Launch }) {
  const opened = launch.claimed || launch.phase === 'done';
  const steps: [boolean, string][] = [
    [
      true,
      L(`請求送到「${launch.computer}」的啟動器`, `Request sent to the launcher on "${launch.computer}"`),
    ],
    [opened, L('開好 AI 視窗', 'Open the AI window')],
    [launch.claimed, L('寫入新 Token', 'Write the new token')],
    [
      launch.connected,
      L('等 AI 連上（通常 1 分鐘內）', 'Wait for the AI to connect (usually within a minute)'),
    ],
  ];
  const active = steps.findIndex(([ok]) => !ok);
  return (
    <ol className="ma-steps ma-launch-steps" data-testid="token-steps">
      {steps.map(([ok, label], i) => (
        <li key={label} data-step={ok ? 'done' : i === active ? 'active' : 'pending'}>
          <span aria-hidden="true">{ok ? '✓' : i === active ? '●' : '○'}</span>
          {label}
        </li>
      ))}
    </ol>
  );
}

interface AutoProps {
  launch: Launch;
  ai: MyAiItem | undefined;
  onClose: () => void;
  onSetup: (ai: MyAiItem) => void;
}

function AutoWay({ launch, ai, onClose, onSetup }: AutoProps) {
  const { way, phase, computer, version } = launch;
  const command = `${LAUNCHER_CLI} start ${location.origin}`;
  const go = (label: string, primary: boolean, disabled: boolean) => (
    <button
      className={primary ? 'btn primary' : 'btn'}
      type="button"
      data-testid="token-launch"
      disabled={disabled}
      onClick={() => void launch.start()}
    >
      {label}
    </button>
  );
  const label = L('換上新 Token 並啟動', 'Replace token and start');
  let badge = '';
  let body: ReactNode;
  if (phase === 'sending' || phase === 'done') {
    body = (
      <>
        <Steps launch={launch} />
        {launch.awaiting && (
          <p className="notice">
            {L('電腦要你按允許，請到電腦上按。', 'The computer is asking for permission. Allow it there.')}
          </p>
        )}
      </>
    );
  } else if (phase === 'failed') {
    body = (
      <>
        <p className="notice">
          {L('確認電腦開著、啟動器在跑，再試一次。', 'Check the computer is on and the launcher is running.')}
        </p>
        {go(L('再試一次', 'Try again'), false, way !== 'ready')}
      </>
    );
  } else if (way === 'loading') {
    body = <p className="notice">{L('正在查啟動器…', 'Checking the launcher…')}</p>;
  } else if (way === 'ready') {
    badge = L('建議', 'Recommended');
    body = (
      <>
        <p className="notice">
          {L(
            `在「${computer}」開視窗並換上新 Token。AI 會讀到自己的工作記憶，接著原本的工作做，不重新簽到。`,
            `Opens a window on "${computer}" with a new token. The AI reads its work memory and carries on without checking in again.`,
          )}
        </p>
        {go(label, true, false)}
        <small className="notice">
          {L(
            '啟動時另發一組新 Token（上面那組同時失效），只給這台電腦、只領一次，平台不留原文。',
            'Starting issues another new token (the one above stops working), sent only to this computer, once. The platform keeps no copy.',
          )}
        </small>
      </>
    );
  } else if (way === 'running') {
    badge = L('舊視窗還開著', 'Old window still open');
    body = (
      <>
        <p className="notice">
          {L(
            `「${computer}」上這隻 AI 的視窗還開著、用的是舊 Token。先停掉再啟動，才不會多開一隻。`,
            `A window of this AI is still open on "${computer}" with the old token. Stop it first so you do not run two.`,
          )}
          {!launch.canStop && L(' 請到那台電腦直接關掉視窗。', ' Close the window on that computer.')}
        </p>
        <div className="row-btns">
          {launch.canStop && (
            <button
              className="btn"
              type="button"
              data-testid="token-stop-old"
              onClick={() => void launch.stopOld().catch((e: Error) => toast(e.message))}
            >
              {L('停掉舊視窗', 'Stop the old window')}
            </button>
          )}
          {go(label, false, true)}
        </div>
      </>
    );
  } else if (way === 'old') {
    badge = L('啟動器要升級', 'Launcher update needed');
    body = (
      <>
        <p className="notice">
          {L(
            `「${computer}」的啟動器${version ? `是 ${version}，` : '版本太舊，'}還不能換新 Token。到那台電腦執行這一行升級，這裡會自己更新。`,
            `The launcher on "${computer}"${version ? ` (${version})` : ''} is too old for this. Run this line there to update it.`,
          )}
        </p>
        <CommandLine command={command} />
        {go(label, false, true)}
      </>
    );
  } else if (way === 'offline') {
    badge = L('電腦離線', 'Computer offline');
    body = (
      <>
        <p className="notice">
          {L(
            `「${computer}」離線。打開那台電腦，執行這一行；變在線後就能按。`,
            `"${computer}" is offline. Turn it on and run this line; the button works once it is online.`,
          )}
        </p>
        <CommandLine command={command} />
        {go(label, false, true)}
      </>
    );
  } else {
    badge = L('還沒開啟動器', 'No launcher yet');
    body = (
      <>
        <p className="notice">
          <b>{L('想一鍵啟動？', 'Want one-click start?')}</b>
          {L(
            '在電腦開啟動器、登記這隻 AI，之後重發就能直接換上新 Token。',
            ' Run the launcher on your computer and register this AI; after that a reissue is one click.',
          )}
        </p>
        <button
          className="btn"
          type="button"
          data-testid="token-setup"
          disabled={!ai}
          onClick={() => {
            if (!ai) return;
            onClose();
            onSetup(ai);
          }}
        >
          {L('看怎麼開（附指令）', 'Show me how (with the command)')}
        </button>
      </>
    );
  }
  const main = phase === 'sending' || (phase === 'idle' && (way === 'ready' || way === 'running'));
  const dim = phase === 'idle' && (way === 'old' || way === 'offline' || way === 'none');
  return (
    <section
      className="tok-way"
      data-testid="token-auto"
      data-way={phase === 'idle' ? way : phase}
      data-main={main ? '' : undefined}
      data-off={dim ? '' : undefined}
    >
      <h3>
        {L('自動啟動', 'Auto start')}
        {badge && <span>{badge}</span>}
      </h3>
      {body}
    </section>
  );
}
