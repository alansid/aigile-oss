import { spawn } from 'node:child_process';

// Only fixed scripts and flags are passed to a shell; site and request data are
// displayed as environment values, never interpreted as code.
const winFolder = `[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.FolderBrowserDialog; $d.Description = $env:AIGILE_DIALOG_PROMPT; if ($d.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.Write($d.SelectedPath); exit 0 }; exit 1`;
const winConfirm = `Add-Type -AssemblyName System.Windows.Forms; Add-Type -AssemblyName System.Drawing; $f = New-Object System.Windows.Forms.Form; $f.Text = 'Aigile'; $f.StartPosition = 'CenterScreen'; $f.Width = 560; $f.Height = 350; $f.MinimizeBox = $false; $f.MaximizeBox = $false; $f.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::FixedDialog; $text = New-Object System.Windows.Forms.Label; $text.Text = $env:AIGILE_DIALOG_PROMPT; $text.SetBounds(20,20,505,215); $f.Controls.Add($text); $no = New-Object System.Windows.Forms.Button; $no.Text = $env:AIGILE_DENY_LABEL; $no.DialogResult = [System.Windows.Forms.DialogResult]::No; $no.SetBounds(305,250,100,35); $f.Controls.Add($no); $yes = New-Object System.Windows.Forms.Button; $yes.Text = $env:AIGILE_ALLOW_LABEL; $yes.DialogResult = [System.Windows.Forms.DialogResult]::Yes; $yes.SetBounds(420,250,105,35); $f.Controls.Add($yes); $f.AcceptButton = $no; $f.CancelButton = $no; $f.Add_Shown({ $no.Focus() }); if ($f.ShowDialog() -eq [System.Windows.Forms.DialogResult]::Yes) { exit 0 }; exit 1`;

const macFolder = `on run argv\nset chosen to choose folder with prompt (item 1 of argv)\nreturn POSIX path of chosen\nend run`;
const macConfirm = `on run argv\nset response to display dialog (item 1 of argv) buttons {"拒絕", "允許"} default button "拒絕" cancel button "拒絕"\nif button returned of response is "允許" then return "allow"\nend run`;

export const dialogLanguage = (env = process.env) => /^(en)(?:[_-]|$)/i.test(env.LC_ALL || env.LC_MESSAGES || env.LANG || Intl.DateTimeFormat().resolvedOptions().locale) ? 'en' : 'zh';

export function dialogCommand(kind, prompt, { platform = process.platform, env = process.env } = {}) {
  if (!['folder', 'confirm'].includes(kind) || typeof prompt !== 'string' || prompt.length > 1200) throw new Error('invalid_dialog');
  const en = dialogLanguage(env) === 'en';
  if (platform === 'win32') return { command:'powershell.exe', args:['-NoLogo','-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(kind === 'folder' ? winFolder : winConfirm, 'utf16le').toString('base64')], env:{ ...env, AIGILE_DIALOG_PROMPT:prompt, AIGILE_DENY_LABEL:en ? 'Deny' : '\u62d2\u7d55', AIGILE_ALLOW_LABEL:en ? 'Allow and remember' : '\u5141\u8a31\u4e26\u8a18\u4f4f' } };
  if (platform === 'darwin') return { command:'osascript', args:['-e',kind === 'folder' ? macFolder : (en ? macConfirm.replaceAll('\u62d2\u7d55', 'Deny').replaceAll('\u5141\u8a31', 'Allow') : macConfirm),'--',prompt], env };
  if (!(env.DISPLAY || env.WAYLAND_DISPLAY)) throw new Error('no_graphical_session');
  return { command:'zenity', args:kind === 'folder' ? ['--file-selection','--directory','--title',prompt] : ['--question','--title=Aigile','--no-markup','--text',prompt,'--default-cancel','--ok-label=允許','--cancel-label=拒絕'], env };
}

export async function runLocalDialog(kind, prompt, { platform = process.platform, env = process.env, spawnFn = spawn, timeoutMs = 120000 } = {}) {
  let spec;
  try { spec = dialogCommand(kind, prompt, { platform, env }); } catch (e) { return { ok:false, reason:e.message }; }
  return new Promise(resolve => {
    let child, result = '', done = false, timer;
    const finish = value => { if (!done) { done = true; clearTimeout(timer); resolve(value); } };
    try { child = spawnFn(spec.command, spec.args, { env:spec.env, windowsHide:false, shell:false, stdio:['ignore','pipe','ignore'] }); }
    catch { return finish({ ok:false, reason:'dialog_unavailable' }); }
    child.stdout?.on('data', data => { result += data.toString(); if (result.length > 4096) { try { child.kill(); } catch {} finish({ok:false,reason:'invalid_result'}); } });
    child.once('error', () => finish({ok:false,reason:'dialog_unavailable'}));
    child.once('close', code => {
      if (code !== 0) return finish({ok:false,reason:'denied'});
      if (kind === 'confirm') return finish(platform === 'darwin' && result.trim() !== 'allow' ? {ok:false,reason:'denied'} : {ok:true});
      const folder = result.replace(/\r?\n$/, '');
      finish(folder ? {ok:true,folder} : {ok:false,reason:'denied'});
    });
    timer = setTimeout(() => { try { child.kill(); } catch {} finish({ok:false,reason:'timeout'}); }, timeoutMs);
  });
}
