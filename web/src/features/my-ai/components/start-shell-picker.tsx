import { useEffect, useState } from 'react';
import { L } from '../../../shared/i18n';
import { currentStartShell, setStartShell, shellOptions } from '../start-shell';

export function StartShellPicker({ onChange }: { onChange?: () => void }) {
  const [selected, setSelected] = useState(currentStartShell);
  useEffect(() => {
    const sync = () => setSelected(currentStartShell());
    window.addEventListener('aigile-start-shell-changed', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('aigile-start-shell-changed', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);
  return (
    <div className="ma-tool" role="tablist" aria-label={L('終端機', 'Terminal')}>
      {shellOptions.map(shell => (
        <button
          key={shell}
          type="button"
          role="tab"
          aria-selected={selected === shell}
          onClick={() => {
            setSelected(shell);
            setStartShell(shell);
            onChange?.();
          }}
          onKeyDown={event => {
            const i = shellOptions.indexOf(shell);
            const next =
              event.key === 'ArrowRight'
                ? (i + 1) % shellOptions.length
                : event.key === 'ArrowLeft'
                  ? (i + shellOptions.length - 1) % shellOptions.length
                  : event.key === 'Home'
                    ? 0
                    : event.key === 'End'
                      ? shellOptions.length - 1
                      : -1;
            if (next < 0) return;
            event.preventDefault();
            const buttons =
              event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
            buttons?.[next]?.focus();
            buttons?.[next]?.click();
          }}
        >
          {shell === 'powershell' ? 'PowerShell' : shell === 'cmd' ? 'cmd' : 'bash'}
        </button>
      ))}
    </div>
  );
}
