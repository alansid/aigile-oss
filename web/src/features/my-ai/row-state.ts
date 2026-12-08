// 每一列左邊一句狀態、右邊最多一顆能按的按鈕。判斷順序照舊版，不改
import {
  canRun,
  isAlive,
  isConnected,
  isLinking,
  isStopped,
  linked,
  minutes,
  needsToken,
  runtimeOf,
  seen,
  stopLate,
  tokenLevel,
} from './ai-state.ts';
import { failRow } from './fail-row.ts';
import { toolName } from './tools.ts';
import type { Action, Dot, MyAi, Row, RowContext } from './types.ts';

export function aiRow(ai: MyAi, c: RowContext): Row {
  const row = (
    dot: Dot,
    text: string,
    sub = '',
    btn: Action | null = null,
    extra: Partial<Row> = {},
  ): Row => ({
    dot,
    text,
    sub,
    btn,
    ...extra,
  });
  const l = ai.launcher || {},
    w = l.window,
    pc = l.launcherName || '';
  const start: Action = ['local-launch', c.L('自動啟動', 'Auto start')],
    manual: Action = ['conn-line', c.L('手動接上', 'Connect manually')],
    stop: Action = ['stop', c.L('停止', 'Stop')],
    how: Action = ['how-stop', c.L('怎麼停？', 'How to stop?')];
  const connect: Action = ['conn', c.L('接上…', 'Connect…')],
    reissue: Action = ['reissue', c.L('重發 Token', 'Reissue token')];
  if (ai.status !== 'active')
    return row('off', c.L('已停用', 'Disabled'), '', ['enable', c.L('重新啟用', 'Re-enable')]);
  if (ai.cloud) {
    const usage: Action = ['tab', c.L('用量', 'Usage')],
      runs = c.L(
        `今天叫醒 ${ai.cloud.today?.runs ?? 0} 次`,
        `woken ${ai.cloud.today?.runs ?? 0} times today`,
      );
    return ai.cloud.state === 'error'
      ? row('bad', c.L('雲端叫不醒', 'Cloud: cannot wake'), ai.cloud.stateNote || '', usage)
      : ai.cloud.state === 'retry'
        ? row('warn', c.L('雲端等重試', 'Cloud: waiting to retry'), ai.cloud.stateNote || '', usage)
        : row('on', c.L('雲端 · 隨時可叫醒', 'Cloud · ready to wake'), runs, usage);
  }
  const fs = ai.forceStop;
  if (fs?.state === 'stopping')
    return row(
      'spin',
      c.L('停止中…', 'Stopping…'),
      c.L(
        `等它下次心跳收到停止（最多 ${fs.waitMin} 分鐘）`,
        `waits for its next heartbeat (up to ${fs.waitMin} min)`,
      ),
    );
  if (fs?.state === 'stopped')
    return row(
      'off',
      c.L('已強制停止', 'Force stopped'),
      `${c.when(fs.at!)} ${fs.byName} · ${c.L('不會叫醒它', 'won’t wake it')}`,
      ['resume', c.L('恢復', 'Resume')],
    );
  if (fs?.state === 'ignored')
    return row(
      'warn',
      c.L('已強制停止，但還在送心跳', 'Force stopped · still sending heartbeats'),
      c.L(`已回停止 ${fs.beats} 次，啟動前會警告`, `replied stop ${fs.beats} times · warns before start`),
      how,
      {
        secondaryBtn: start,
        extraBtn: manual,
        btnDisabled: !!(l.registered && !l.launcherOnline),
      },
    );
  if (tokenLevel(ai.expiresAt, c.now) === 'expired')
    return row('bad', c.L('Token 已過期，連不上', 'Token expired, cannot connect'), '', reissue);
  if (ai.launcherLoading) return row('spin', c.L('讀取中…', 'Loading…'));
  if (ai.launcherFailed)
    return row('warn', c.L('讀不到電腦狀態', 'Can’t read computer status'), '', [
      'reload',
      c.L('重新讀取', 'Reload'),
    ]);
  if (l.pendingJob?.detail === 'awaiting_local_confirmation')
    return row(
      'spin',
      c.L('等待電腦本人確認', 'Waiting for confirmation on the computer'),
      c.L('請到電腦上按允許或拒絕', 'Allow or deny on the computer'),
    );
  if (l.pendingJob)
    return row('spin', c.L('正在啟動…', 'Starting…'), c.L('等電腦收到', 'waiting for the computer'));
  const alive = isAlive(ai, c.now),
    work = alive ? (ai.working ? c.L('做事中', 'Working') : c.L('待命中', 'Standing by')) : '';
  // watcher 回報的本機狀態：它還在線不代表叫得動。等核准、視窗不能接工、接入故障分開講
  const rt = runtimeOf(ai);
  if (rt?.session === 'waiting_approval')
    return row(
      'warn',
      c.L('等待核准', 'Waiting for approval'),
      c.L('等你到它的 Codex 視窗按核准', 'approve it in its Codex window'),
      w?.canStop ? stop : null,
    );
  if (rt?.transport === 'auth_failed' || rt?.transport === 'disconnected')
    return row(
      'bad',
      c.L('接入故障', 'Connection fault'),
      c.L('到那台電腦跑 aigile-doctor 看原因', 'run aigile-doctor on that computer'),
      w?.canStop ? stop : null,
    );
  if (rt?.wakeCapUntil && Date.parse(rt.wakeCapUntil) > c.now)
    return row(
      'warn',
      c.L('喚醒上限中', 'Wake limit reached'),
      c.L(`${c.when(rt.wakeCapUntil)} 後再叫`, `resumes ${c.when(rt.wakeCapUntil)}`),
      w?.canStop ? stop : null,
    );
  if (rt?.circuitOpen)
    return row(
      'warn',
      c.L('派工異常', 'Delivery problem'),
      c.L(
        '連續叫不進去，到那台電腦跑 aigile-doctor 看原因',
        'Wakes keep failing; run aigile-doctor on that computer',
      ),
      w?.canStop ? stop : null,
    );
  if (ai.launchError === 'window_still_open')
    return row(
      'warn',
      c.L('這隻 AI 的視窗確實還開著', 'This AI window is still open'),
      c.L(`${l.folder || ''}，請切過去用`, `${l.folder || ''} — switch to that window`),
      how,
    );
  if (l.upgradeFailure)
    return row(
      'warn',
      c.L('啟動器自動更新失敗', 'Launcher automatic update failed'),
      c.L('請更新啟動器後重試。', 'Update the launcher and retry.'),
      ['how-update', c.L('怎麼更新？', 'How to update?')],
    );
  if (w) {
    const many =
      (w.jobIds?.length || 1) > 1
        ? c.L(`開了 ${w.jobIds!.length} 個視窗`, `${w.jobIds!.length} windows open`)
        : '';
    if (w.stopping) {
      if (!w.online)
        return row('off', c.L('電腦離線，連上就停', 'Computer offline, stops once it connects'), '', [
          'stop-cancel',
          c.L('取消停止', 'Cancel stop'),
        ]);
      if (w.now)
        return row(
          'spin',
          c.L('正在關視窗…', 'Closing the window…'),
          c.L('你按了立刻關', 'you chose Close now'),
        );
      if (w.done) return row('spin', c.L('收完了，正在關視窗…', 'Wrapped up, closing the window…'));
      if (stopLate(w, c.now))
        return row(
          'warn',
          c.L('2 分鐘還沒收完，立刻關可能沒存到', 'Not finished after 2 minutes; closing now may lose work'),
          '',
          ['stop-wait', c.L('再等 2 分鐘', 'Wait 2 more min')],
        );
      return row(
        'spin',
        c.L('收尾中', 'Wrapping up'),
        c.L('存進度、交接中', 'saving progress'),
        ['stop-now', c.L('立刻關', 'Close now')],
        { until: w.until },
      );
    }
    if (!w.online)
      return row(
        'warn',
        c.L('電腦斷線 · 視窗可能還開著', 'Computer disconnected · window may still be open'),
        pc,
        stop,
      );
    if (ai.reissuedAt && Date.parse(ai.reissuedAt) > ai.openedAt)
      return row(
        'warn',
        c.L(
          '剛重發 Token，視窗還在用舊的，要重開',
          'Token was reissued; this window still uses the old one. Restart it',
        ),
        '',
        w.canStop ? stop : how,
      );
    const connected = linked(ai);
    if (isLinking(ai, c.now))
      return row(
        'spin',
        connected
          ? c.L('正在連上視窗…', 'Connecting to the window…')
          : c.L('視窗開了，等 AI 連上…', 'Window open, waiting for AI…'),
        '',
        null,
        connected ? {} : { since: ai.openedAt },
      );
    if (!connected)
      return row(
        'warn',
        c.L(
          `視窗開了，但 AI ${minutes(c.now - ai.openedAt)} 分鐘沒連上`,
          `Window open, but the AI has not connected for ${minutes(c.now - ai.openedAt)} min`,
        ),
        pc,
        l.registered && l.launcherOnline ? start : how,
      );
    if (!alive)
      return row(
        'warn',
        c.L(
          `視窗開著，AI ${minutes(c.now - seen(ai))} 分鐘沒回應`,
          `Window open, AI silent for ${minutes(c.now - seen(ai))} min`,
        ),
        pc,
        w.canStop ? stop : l.registered && l.launcherOnline ? start : how,
      );
    if (!w.canStop)
      return row(
        'on',
        c.L('在線', 'Online'),
        c.L('這個視窗要到電腦上關', 'close this window on the computer'),
        how,
      );
    return row('on', work, [ai.working, many || pc].filter(Boolean).join(' · '), stop);
  }
  if (alive) {
    if (['closed', 'unavailable', 'marker_missing'].includes(rt?.session ?? ''))
      return row(
        'off',
        c.L('前景不能接工', 'Window can’t take work'),
        rt?.session === 'closed'
          ? c.L('視窗已關，工作會等它下次開窗', 'window closed; work waits until it opens')
          : c.L('視窗還在但接不到工作，重貼一行啟動', 'paste the one-line start again'),
        l.registered && l.launcherOnline && canRun(ai, c.tool) ? start : null,
      );
    const back = Date.parse(fs?.reconnectedAt || '') || 0;
    return row(
      'on',
      c.L('在線', 'Online'),
      back && c.now - back < 1800_000
        ? c.L(
            `${c.when(fs!.reconnectedAt!)} 在電腦上重新接入，強制停止已解除`,
            `reconnected ${c.when(fs!.reconnectedAt!)}; force stop cleared`,
          )
        : c.L('自己開的視窗', 'your own window'),
      ['force-stop', c.L('強制停止', 'Force stop')],
    );
  }
  const stopped = l.stopped;
  if (stopped && isStopped(ai) && c.now - Date.parse(stopped.at) < 1800_000)
    return stopped.wrapped
      ? row(
          'off',
          c.L('已停止', 'Stopped'),
          `${c.when(stopped.at)}${stopped.saved ? c.L(' · 進度已存', ' · progress saved') : ''}`,
          start,
          { secondaryBtn: manual, btnDisabled: !!(l.registered && !l.launcherOnline) },
        )
      : row(
          'warn',
          c.L('已停止 · 沒收尾，最後一步可能沒存', 'Stopped without wrapping up; the last step may be lost'),
          c.when(stopped.at),
          start,
          { secondaryBtn: manual, btnDisabled: !!(l.registered && !l.launcherOnline) },
        );
  // 電腦已離線就別拿舊的失敗紀錄放「啟動」；「30 秒沒回應」那格定稿照放
  if (
    ai.launchError &&
    !['電腦不在線', '電腦已停用'].includes(ai.launchError) &&
    (!l.registered || l.launcherOnline || ai.launchError === '電腦沒回應')
  )
    return failRow(ai, ai.launchError, c);
  const closed = l.lastClosed;
  if (
    closed &&
    !closed.byWeb &&
    closed.short &&
    c.now - Date.parse(closed.at) < 1800_000 &&
    l.registered &&
    l.launcherOnline
  )
    return row(
      'off',
      c.L('視窗開了又關', 'The window opened and closed'),
      c.when(closed.at) +
        (seen(ai) < Date.parse(closed.createdAt)
          ? c.L(' · 可能是工具登入過期', ' · the tool may be signed out')
          : ''),
      start,
      { secondaryBtn: manual },
    );
  const closedTool = c.closedTool;
  if (closedTool)
    return row(
      'warn',
      c.L(
        `${toolName(closedTool)} 被管理員關了，要換工具`,
        `${toolName(closedTool)} was turned off by an admin; pick another tool`,
      ),
      '',
      connect,
    );
  if (needsToken(ai, c.now))
    return row(
      'off',
      isConnected(ai) ? c.L('沒在跑', 'Not running') : c.L('還沒接上', 'Not connected'),
      '',
      reissue,
    );
  if (l.registered && canRun(ai, c.tool)) {
    if (ai.removalPending)
      return row('spin', c.L('資料夾正在取消登記…', 'Removing the folder registration…'));
    const last = seen(ai) ? c.L(`上次 ${c.when(ai.lastSeenAt!)}`, `last ${c.when(ai.lastSeenAt!)}`) : '';
    if (!l.launcherOnline)
      return row(
        'off',
        isConnected(ai) ? c.L('沒在跑', 'Not running') : c.L('還沒啟動過', 'Never started'),
        c.L(`「${pc}」離線，開機後可按自動啟動`, `"${pc}" is offline; Auto start works once it is back`),
        start,
        { secondaryBtn: manual, btnDisabled: true },
      );
    return isConnected(ai)
      ? row(
          'off',
          c.L('沒在跑', 'Not running'),
          [
            last,
            pc,
            ai.otherComputers
              ? c.L(
                  `另配了 ${ai.otherComputers} 台，在 ⋯ 換`,
                  `${ai.otherComputers} more computers, switch in ⋯`,
                )
              : '',
          ]
            .filter(Boolean)
            .join(' · '),
          start,
          { secondaryBtn: manual },
        )
      : row('off', c.L('還沒啟動過', 'Never started'), pc, start, { secondaryBtn: manual });
  }
  if (l.computerRemoved)
    return row(
      'off',
      c.L('沒在跑', 'Not running'),
      c.L('原本的電腦已移除', 'its computer was removed'),
      start,
      { secondaryBtn: manual },
    );
  if (isConnected(ai))
    return row(
      'off',
      c.L('沒在跑', 'Not running'),
      c.L('上次是自己開的視窗，還沒登記啟動器', 'last run in your own window · no launcher registered'),
      start,
      { secondaryBtn: manual },
    );
  const copied = c.copiedAt,
    tool = c.tool;
  return row(
    'off',
    c.L('還沒接上', 'Not connected'),
    copied
      ? c.L(
          `${c.when(new Date(copied).toISOString())} 複製了接入文字，還沒貼`,
          `copied ${c.when(new Date(copied).toISOString())}, not pasted yet`,
        )
      : !tool
        ? c.L('還沒選工具', 'no tool chosen yet')
        : !canRun(ai, c.tool)
          ? c.L('這個工具要自己貼一行', 'this tool connects by pasting one line')
          : '',
    start,
    { secondaryBtn: manual },
  );
}
