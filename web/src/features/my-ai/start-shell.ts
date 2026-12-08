export type StartShell = 'powershell' | 'cmd' | 'bash';
export const shellOptions: StartShell[] = ['powershell', 'cmd', 'bash'];
const key = 'aigile-start-shell';
let selectedInMemory: StartShell | null = null;

export function currentStartShell(): StartShell {
  try {
    const saved = localStorage.getItem(key);
    if (shellOptions.includes(saved as StartShell)) return saved as StartShell;
  } catch {
    /* Use the platform default if storage is unavailable. */
  }
  return selectedInMemory ?? (/windows/i.test(navigator.userAgent) ? 'powershell' : 'bash');
}

export function setStartShell(shell: StartShell) {
  selectedInMemory = shell;
  try {
    localStorage.setItem(key, shell);
  } catch {
    /* Storage may be unavailable. */
  }
  window.dispatchEvent(new Event('aigile-start-shell-changed'));
}
