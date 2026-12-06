// 「在電腦上跑」：選電腦、資料夾、工具；沒有電腦就給配對指令
import { useEffect, useState } from 'react';
import { api, ApiError } from '../../../shared/api/api';
import { L, lang, t } from '../../../shared/i18n';
import { Select } from '../../../shared/ui/select';
import { Sheet, SheetTitle } from '../../../shared/ui/sheet';
import { folderName, oldComputers, platformName, shortPath } from '../computers';
import { AI_TOOLS, LAUNCHER_CLI } from '../tools';
import type { Computer, LauncherInfo, MyAiItem } from '../types';
import { usePairing, type Paired } from '../use-pairing';
import { when } from '../when';
import { CommandLine } from './command-line';

const RUNNABLE = ['claude', 'codex', 'antigravity'];
const seen = (c: Computer) =>
  c.online
    ? L('在線', 'Online')
    : c.lastSeenAt
      ? L('離線 · 最後在線 ', 'Offline · last seen ') + when(c.lastSeenAt)
      : L('離線', 'Offline');
const optionText = (c: Computer) => `${c.name} · ${platformName(c.platform)} · ${seen(c)}`;
const fetchComputers = async () => (await api<LauncherInfo>('/api/launcher')).launchers;

interface Props {
  ai: MyAiItem;
  info: LauncherInfo;
  /** 這隻 AI 目前選的工具、被管理員關掉的工具 */
  tool: string;
  off: Set<string>;
  onClose: () => void;
  onLaunched: (tool: string) => void;
}

export function LaunchDialog({ ai, info, tool: chosenTool, off, onClose, onLaunched }: Props) {
  const binding = info.ais[ai.participantId];
  const tools = AI_TOOLS.filter(([v]) => RUNNABLE.includes(v) && !off.has(v));
  const [computers, setComputers] = useState(info.launchers);
  const old = oldComputers(computers);
  const [device, setDevice] = useState(() => {
    if (computers.some(c => c.id === binding?.launcherId)) return binding!.launcherId!;
    return computers.find(c => !oldComputers(computers).has(c.id))?.id ?? '';
  });
  const [picked, setPicked] = useState<string | null>(null);
  const [tool, setTool] = useState(
    () => [binding?.tool, ai.tool, chosenTool].find(v => tools.some(([x]) => x === v)) ?? '',
  );
  const [paired, setPaired] = useState<Paired | null>(null);
  const [moved, setMoved] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const pc = computers.find(c => c.id === device);
  const folders = pc?.folders ?? [];
  const remembered = [
    paired?.folder,
    binding?.launcherId === device ? binding.folder : undefined,
    folders[0],
  ].find(f => f && folders.includes(f));
  // moved：登記的路徑改過了，要他重新選一次
  const folder = moved ? '' : picked && folders.includes(picked) ? picked : (remembered ?? '');
  const shared = (pc?.ais ?? [])
    .filter(a => a.folder === folder && a.aiId !== ai.participantId)
    .map(a => a.name)
    .join('、');

  const onPaired = async (p: Paired) => {
    try {
      const list = await fetchComputers();
      setComputers(list);
      if (!list.some(c => c.id === p.launcherId)) return;
      setDevice(p.launcherId);
      setPaired(p);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const pairing = usePairing(!pc, onPaired);

  // 電腦離線時每 3 秒重看一次，啟動器連回來就能直接按啟動
  const offline = !!pc && !pc.online;
  useEffect(() => {
    if (!offline) return;
    const timer = window.setInterval(() => {
      fetchComputers().then(
        list => list.find(c => c.id === device)?.online && setComputers(list),
        () => {}, // 讀不到就等下一輪
      );
    }, 3000);
    return () => clearInterval(timer);
  }, [offline, device]);

  const choose = (id: string) => {
    setDevice(id);
    setPicked(null);
    setPaired(null);
    setMoved(false);
    setError('');
  };

  const option = (c: Computer, group?: string) => ({
    value: c.id,
    label: optionText(c),
    keep: true,
    group,
  });
  const deviceOptions = [
    ...computers.filter(c => !old.has(c.id)).map(c => option(c)),
    { value: '', label: L('＋ 新電腦…', '＋ New computer…'), keep: true },
    ...computers
      .filter(c => old.has(c.id))
      .map(c => option(c, L('舊的電腦（同名，不在線）', 'Older entries (same name, offline)'))),
  ];
  const folderOptions = [
    ...(moved ? [{ value: '', label: '請重新選擇資料夾' }] : []),
    ...folders.map(f => ({ value: f, label: folderName(f), keep: true })),
  ];

  async function submit() {
    if (!tool) return setError(t('請選擇工具'));
    if (!device) return;
    setBusy(true);
    try {
      await api(`/api/my-ais/${encodeURIComponent(ai.participantId)}/launch`, {
        method: 'POST',
        body: { launcherId: device, folder, tool },
      });
      onLaunched(tool);
    } catch (e) {
      setBusy(false);
      if ((e as ApiError).code !== 'WORKSPACE_CHANGED') return setError((e as Error).message);
      try {
        setComputers(await fetchComputers());
        setPicked(null);
        setMoved(true);
      } catch (again) {
        setError((again as Error).message);
      }
    }
  }

  return (
    <Sheet onClose={onClose}>
      <form onSubmit={e => (e.preventDefault(), void submit())}>
        <div className="ma-launch-body">
          <SheetTitle>
            {L('在電腦上跑 · ', 'Run on a computer · ')}
            {ai.name}
          </SheetTitle>
          <label>
            {t('哪台電腦')}
            <Select
              label={t('哪台電腦')}
              value={device}
              options={deviceOptions}
              onChange={choose}
              menuMax={520}
              testId="launch-device"
            />
          </label>
          {offline && (
            <div data-offline>
              <p>
                {t(
                  '那台電腦沒開，或啟動器沒在跑。打開那台電腦，開終端機執行這一行；這裡變「在線」後按啟動。',
                )}
              </p>
              <CommandLine command={`${LAUNCHER_CLI} start ${location.origin}`} />
            </div>
          )}
          {pc && (
            <label>
              {t('哪個資料夾')}
              <Select
                label={t('哪個資料夾')}
                value={folder}
                options={folderOptions}
                onChange={v => (setPicked(v), setMoved(false))}
                invalid={moved}
                menuMax={520}
                testId="launch-folder"
              />
              <small data-folder-path title={folder}>
                {folder && shortPath(folder)}
                {shared && ' · ' + (lang() === 'en' ? `${shared} also uses this folder` : `${shared} 也在用`)}
              </small>
              {moved && (
                <small data-folder-warning>{t('這個資料夾的登記改過了（路徑不同），請重新選一次。')}</small>
              )}
            </label>
          )}
          {pc?.online && !paired && (
            <div data-add>
              <p>
                {t(
                  '在所選電腦上，於要登記為 AI 工作資料夾的目錄開啟終端機，執行這一行。完成後重新開啟此視窗。',
                )}
              </p>
              <CommandLine command={`${LAUNCHER_CLI} add ${location.origin}`} />
            </div>
          )}
          {!pc && (
            <div data-pair>
              <p>
                {t('在新電腦上，到這隻 AI 的工作資料夾開終端機，執行這一行。跑完就配好，不用再回來輸入。')}
              </p>
              <CommandLine command={pairing.command} />
              <p className="muted small" aria-live="polite">
                {pairing.error ||
                  (pairing.expired
                    ? t('這組碼已過期。')
                    : pairing.command
                      ? t('這組碼 10 分鐘內有效、只能用一次，只給你自己的電腦用。')
                      : t('產生一次性碼中…'))}
                {pairing.expired && (
                  <button className="link small" type="button" onClick={pairing.renew}>
                    {t('重新產生')}
                  </button>
                )}
              </p>
            </div>
          )}
          {pc && paired && (
            <p role="status">
              {t(
                `已配上：${paired.name} · ${platformName(paired.platform)}，資料夾 ${paired.folder}。確認是你的電腦後按「啟動」。`,
              )}
            </p>
          )}
          <label>
            {t('用什麼工具')}
            <Select
              label={t('用什麼工具')}
              value={tool}
              options={[
                { value: '', label: '請選擇工具' },
                ...tools.map(([value, label]) => ({ value, label })),
              ]}
              onChange={setTool}
              testId="launch-tool"
            />
          </label>
          <p role="alert">{error}</p>
        </div>
        <footer>
          {(!pc || paired) && <small>{t('在新資料夾設定會發新 Token，用舊 Token 的連線會停止。')}</small>}
          <div>
            <button className="btn" type="button" onClick={onClose}>
              {L('取消', 'Cancel')}
            </button>
            <button
              className="btn primary"
              type="submit"
              disabled={busy || !pc?.online || !folder}
              data-testid="launch-go"
            >
              {t('啟動')}
            </button>
          </div>
        </footer>
      </form>
    </Sheet>
  );
}
