import { L } from '../../../shared/i18n';
import { copyText } from '../../../shared/ui/copy';

export function CommandLine({ command }: { command: string }) {
  return (
    <div className="ma-launch-line" hidden={!command}>
      <code>{command}</code>
      <button className="btn small" type="button" onClick={() => void copyText(command)}>
        {L('複製', 'Copy')}
      </button>
    </div>
  );
}
