// 停止這個視窗、強制停止、恢復
import { useState } from 'react';
import { L } from '../../../shared/i18n';
import { Sheet, SheetTitle } from '../../../shared/ui/sheet';
import { toast } from '../../../shared/ui/toast';
import { copyStartLine, hasStartLine } from '../start-line';
import type { MyAiItem } from '../types';
import { StartShellPicker } from './start-shell-picker';

interface Base {
  ai: MyAiItem;
  onClose: () => void;
}
const cancel = () => L('取消', 'Cancel');

/** 主要是先收尾；左下紅字立刻關（外面再確認一次） */
export function StopDialog({ ai, onClose, onPick }: Base & { onPick: (how: 'wrap' | 'now') => void }) {
  const windows = ai.launcher?.window?.windows ?? [];
  const n = windows.length || 1;
  return (
    <Sheet className="ma-stop-dialog" onClose={onClose}>
      <form onSubmit={e => (e.preventDefault(), onPick('wrap'))}>
        <div className="ma-launch-body">
          <SheetTitle>
            {n > 1
              ? L(`停止「${ai.name}」？`, `Stop "${ai.name}"?`)
              : L('停止這個視窗？', 'Stop this window?')}
          </SheetTitle>
          {n > 1 && (
            <>
              <p>
                {L('開了 ', '')}
                <b>
                  {n}
                  {L(' 個視窗', ' windows')}
                </b>
                {L('，會一起停：', ' are open and will all stop:')}
              </p>
              <ul>
                {windows.map((w, i) => (
                  <li key={i}>
                    {w.launcherName} · {w.folder}
                  </li>
                ))}
              </ul>
            </>
          )}
          <p>
            {L(
              '先請 AI 收尾（存進度、回一則），最多等 2 分鐘再關。下次按「啟動」就能再開；重開機不會自己起來。',
              'The AI wraps up first (saves progress and replies), for up to 2 minutes. Press Start to open it again.',
            )}
          </p>
        </div>
        <footer>
          <div>
            <button
              className="link ma-stop-now"
              type="button"
              data-testid="stop-now"
              onClick={() => onPick('now')}
            >
              {L('立刻關（不等收尾）', 'Close now (no wrap-up)')}
            </button>
            <button className="btn" type="button" onClick={onClose}>
              {cancel()}
            </button>
            <button className="btn primary" type="submit" autoFocus data-testid="stop-wrap">
              {n > 1 ? L(`停止 ${n} 個視窗`, `Stop ${n} windows`) : L('停止', 'Stop')}
            </button>
          </div>
        </footer>
      </form>
    </Sheet>
  );
}

export function ForceStopDialog({ ai, onClose, onConfirm }: Base & { onConfirm: () => Promise<unknown> }) {
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const l = ai.launcher || {};
  const pc = l.window?.launcherName || l.launcherName;
  const place = pc ? <b>{[pc, l.folder].filter(Boolean).join(' · ')}</b> : L('它的電腦', 'its computer');
  async function go() {
    setBusy(true);
    try {
      await onConfirm();
      onClose();
    } catch (e) {
      toast((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <Sheet className="fs-dialog" onClose={onClose}>
      <form onSubmit={e => e.preventDefault()}>
        <div className="ma-launch-body">
          <SheetTitle>{L(`強制停止「${ai.name}」？`, `Force stop "${ai.name}"?`)}</SheetTitle>
          <p>
            {L('會停掉 ', 'This stops the following on ')}
            {place}
            {L(' 上這隻 AI 的：', ' for this AI:')}
          </p>
          <ul className="fs-list">
            <li>{L('接入程式（watcher）', 'The connector (watcher)')}</li>
            <li>{L('等待腳本', 'The wait script')}</li>
            <li>{L('叫醒的視窗', 'Windows it was woken in')}</li>
          </ul>
          <p className="muted small">
            {L(
              '它們下次心跳收到停止就自己結束。平台馬上改成「已停止」，之後不叫醒它。',
              'They exit when the next heartbeat gets the stop. The platform marks it stopped right away and won’t wake it.',
            )}
          </p>
          <div className="fs-warn">
            <b>{L('不等收尾', 'Doesn’t wait to wrap up')}</b>
            {L(
              '正在做的那一步可能沒存到。卡片不動、資料不刪，輪到它的步驟留著。',
              'The step in progress may be lost. Cards and data stay; its steps remain assigned.',
            )}
          </div>
          <label className="fs-check">
            <input
              type="checkbox"
              checked={agreed}
              onChange={e => setAgreed(e.target.checked)}
              data-testid="fs-ok"
            />{' '}
            {L('我知道它手上的事會停在一半', 'I understand its work will stop midway')}
          </label>
        </div>
        <footer>
          <div>
            <button className="btn" type="button" onClick={onClose}>
              {cancel()}
            </button>
            <button
              className="btn danger"
              type="button"
              disabled={!agreed || busy}
              onClick={go}
              data-testid="fs-go"
            >
              {L('強制停止', 'Force stop')}
            </button>
          </div>
        </footer>
      </form>
    </Sheet>
  );
}

interface ResumeProps extends Base {
  tool: string;
  canRun: boolean;
  onResume: (way: 'launcher' | 'command') => Promise<unknown>;
}

export function ResumeDialog({ ai, tool, canRun, onClose, onResume }: ResumeProps) {
  const [way, setWay] = useState<'launcher' | 'command'>(canRun ? 'launcher' : 'command');
  const [busy, setBusy] = useState(false);
  const pc = ai.launcher?.launcherName ?? '';
  const copy = () => copyStartLine(ai.participantId, tool).then(toast, (e: Error) => toast(e.message));
  async function go() {
    setBusy(true);
    try {
      await onResume(way);
    } catch (e) {
      toast((e as Error).message);
    }
    onClose();
  }
  return (
    <Sheet className="fs-dialog" onClose={onClose}>
      <form onSubmit={e => e.preventDefault()}>
        <div className="ma-launch-body">
          <SheetTitle>{L(`恢復「${ai.name}」？`, `Resume "${ai.name}"?`)}</SheetTitle>
          <p>
            {L(
              '解除強制停止，平台可以再叫醒它。電腦上的程式已經結束了，還要開起來：',
              'Clears the force stop so it can be woken again. The programs on the computer have exited, so start it:',
            )}
          </p>
          <label className="fs-way">
            <input
              type="radio"
              name="way"
              disabled={!canRun}
              checked={way === 'launcher'}
              onChange={() => setWay('launcher')}
            />
            <span>
              <b>{L('用啟動器啟動', 'Start with launcher')}</b>
              <small>
                {canRun
                  ? L(`${pc} 在線，按了直接開`, `${pc} is online; starts right away`)
                  : L('沒有在線的啟動器', 'No launcher online')}
              </small>
            </span>
          </label>
          <label className="fs-way">
            <input type="radio" name="way" checked={way === 'command'} onChange={() => setWay('command')} />
            <span>
              <b>{L('我到電腦上重跑接入指令', 'I’ll rerun the connect command on the computer')}</b>
            </span>
          </label>
          {hasStartLine(tool) && (
            <>
              <StartShellPicker />
              <button className="btn small" type="button" onClick={copy}>
                {L('複製一行啟動', 'Copy the start line')}
              </button>
            </>
          )}
        </div>
        <footer>
          <div>
            <button className="btn" type="button" onClick={onClose}>
              {cancel()}
            </button>
            <button
              className="btn primary"
              type="button"
              disabled={busy}
              onClick={go}
              data-testid="resume-go"
            >
              {L('恢復', 'Resume')}
            </button>
          </div>
        </footer>
      </form>
    </Sheet>
  );
}
