// 啟動失敗的代號 → 白話原因＋怎麼辦
import { toolName } from './tools.ts';
import type { Action, Dot, MyAi, Row, RowContext } from './types.ts';

export function failRow(ai: MyAi, code: string, c: RowContext): Row {
  const l = ai.launcher || {},
    pc = l.launcherName || c.L('那台電腦', 'that computer'),
    tool = toolName(l.tool || c.tool) || c.L('工具', 'the tool');
  const folderBtn: Action = ['local-change', c.L('換資料夾…', 'Change folder…')],
    start: Action = ['local-launch', c.L('啟動', 'Start')];
  const row = (dot: Dot, text: string, sub: string, btn: Action): Row => ({ dot, text, sub, btn });
  if (code === 'launcher_update_required')
    return row('warn', c.L('這台電腦的啟動器要更新', 'The launcher on this computer needs an update'), '', [
      'how-update',
      c.L('怎麼更新？', 'How to update?'),
    ]);
  if (code === '電腦沒回應')
    return row(
      'bad',
      c.L(`${pc} 30 秒沒回應`, `${pc} did not respond in 30 seconds`),
      c.L('確認電腦開著、啟動器有在跑', 'Check it is on and the launcher is running'),
      start,
    );
  if (code === 'folder missing')
    return row(
      'bad',
      c.L(`找不到資料夾 ${l.folder || ''}`, `Folder not found ${l.folder || ''}`),
      c.L('被移走或改名了，請重選資料夾', 'It was moved or renamed. Pick a folder again'),
      folderBtn,
    );
  if (code === 'folder not registered')
    return row(
      'bad',
      c.L('這個資料夾沒有登記', 'This folder is not registered'),
      c.L('請重選資料夾', 'Pick a folder again'),
      folderBtn,
    );
  if (code === 'spawn_failed')
    return row(
      'bad',
      c.L(`開不了 ${tool}`, `Could not open ${tool}`),
      c.L('確認那台電腦裝了這個工具、登入沒過期', 'Check it is installed and signed in on that computer'),
      folderBtn,
    );
  if (code === 'tool not allowed')
    return row(
      'bad',
      c.L(`${tool} 在那台電腦被關掉了`, `${tool} is turned off on that computer`),
      c.L('換一個資料夾或工具', 'Pick another folder or tool'),
      folderBtn,
    );
  return row(
    'bad',
    c.L('沒有開成功', 'Could not start'),
    c.L('再試一次；還是不行就換電腦或資料夾', 'Try again, or change computer or folder'),
    start,
  );
}
