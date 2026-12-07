// 依開著哪一種畫對話框
import { api } from '../../../shared/api/api';
import { rowContext } from '../row-context';
import type { LauncherInfo, MyAiItem } from '../types';
import type { useAiActions } from '../use-ai-actions';
import type { Tools } from '../use-tools';
import { HowStopDialog, HowUpdateDialog, LaunchLogDialog } from './info-dialogs';
import { LaunchDialog } from './launch-dialog';
import { ForceStopDialog, ResumeDialog, StopDialog } from './stop-dialogs';

interface Props {
  actions: ReturnType<typeof useAiActions>;
  items: MyAiItem[];
  launcher: LauncherInfo | undefined;
  tools: Tools;
  off: Set<string>;
  now: number;
  reload: () => Promise<unknown>;
}

export function AiDialogs({ actions, items, launcher, tools, off, now, reload }: Props) {
  const open = actions.dialog;
  const ai = open && items.find(a => a.participantId === open.id);
  if (!open || !ai) return null;
  const close = actions.closeDialog;
  const path = `/api/my-ais/${encodeURIComponent(ai.participantId)}`;
  const post = (what: string, body: unknown) => api(`${path}/${what}`, { method: 'POST', body });
  const tool = tools.of(ai);

  switch (open.kind) {
    case 'stop':
      return (
        <StopDialog ai={ai} onClose={close} onPick={how => (close(), void actions.stop(ai, `stop-${how}`))} />
      );
    case 'force-stop':
      return (
        <ForceStopDialog ai={ai} onClose={close} onConfirm={() => post('force-stop', {}).then(reload)} />
      );
    case 'resume':
      return (
        <ResumeDialog
          ai={ai}
          tool={tool}
          canRun={
            !!(ai.launcher?.registered && ai.launcher.launcherOnline) && !['copilot', 'other'].includes(tool)
          }
          onClose={() => (close(), void reload())}
          onResume={async way => {
            await post('resume', { way });
            if (way === 'launcher') await post('launch', {});
          }}
        />
      );
    case 'how-stop':
      return <HowStopDialog ai={ai} onClose={close} />;
    case 'how-update':
      return <HowUpdateDialog onClose={close} />;
    case 'logs':
      return (
        <LaunchLogDialog
          ai={ai}
          logs={launcher?.logs ?? []}
          context={rowContext(ai, tools, now)}
          onClose={close}
        />
      );
    case 'launch':
      return launcher ? (
        <LaunchDialog
          ai={ai}
          info={launcher}
          tool={tool}
          off={off}
          context={rowContext(ai, tools, now)}
          onClose={close}
          onLaunched={picked => {
            tools.set(ai, picked);
            close();
            void reload();
          }}
        />
      ) : null;
  }
}
