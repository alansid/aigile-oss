// 「在電腦上跑」：選電腦、資料夾、工具；沒有電腦就給配對指令
import { useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../../../shared/api/api';
import { L, lang, t } from '../../../shared/i18n';
import { Select } from '../../../shared/ui/select';
import { Sheet, SheetTitle } from '../../../shared/ui/sheet';
import { folderName, oldComputers, platformName, shortPath } from '../computers';
import { AI_TOOLS, LAUNCHER_CLI } from '../tools';
import type { Computer, LauncherInfo, MyAiItem, RowContext } from '../types';
import { usePairing, type Paired } from '../use-pairing';
import { when } from '../when';
import { CommandLine } from './command-line';
import { LaunchProgress } from './launch-progress';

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
  context: RowContext;
  onClose: () => void;
  onLaunched: (tool: string) => void;
}

export function LaunchDialog({ ai, info, tool: chosenTool, off, context, onClose, onLaunched }: Props) {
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
  const [updateRejected, setUpdateRejected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [job, setJob] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [pickNote, setPickNote] = useState('');
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => void (alive.current = false);
  }, []);

  const pc = computers.find(c => c.id === device);
  const canPick = !!pc?.capabilities?.includes('local-consent-v1');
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
  const oldLauncher = !!pc && !canPick;
  useEffect(() => {
    if (!offline && !oldLauncher) return;
    const timer = window.setInterval(() => {
      fetchComputers().then(
        list => list.some(c => c.id === device) && setComputers(list),
        () => {}, // 讀不到就等下一輪
      );
    }, 3000);
    return () => clearInterval(timer);
  }, [offline, oldLauncher, device]);

  const choose = (id: string) => {
    setDevice(id);
    setPicked(null);
    setPaired(null);
    setMoved(false);
    setError('');
    setUpdateRejected(false);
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

  // 沒綁過這組（電腦＋資料夾＋工具）：送出後要到電腦上由本人按允許
  const needsConsent = !!(
    pc &&
    folder &&
    tool &&
    !(binding?.launcherId === pc.id && binding.folder === folder && binding.tool === tool)
  );
  const needsUpdate = !!pc?.online && (!canPick || updateRejected);

  async function pickFolder() {
    if (!pc?.online || picking) return;
    if (!canPick) return setPickNote(t('請先更新啟動器。'));
    const id = pc.id;
    const endpoint = `/api/launchers/${encodeURIComponent(id)}/folder-request`;
    setPicking(true);
    setPickNote(t('請在該電腦選擇資料夾。'));
    try {
      const request = await api<{ id: string }>(endpoint, { method: 'POST' });
      for (;;) {
        await new Promise(r => setTimeout(r, 1500));
        if (!alive.current) return;
        const r = await api<{ id: string; status: string; folder?: string }>(endpoint);
        if (r.id !== request.id) throw new Error(t('請求已改變，請重試。'));
        if (r.status === 'pending' || r.status === 'claimed') continue;
        if (r.status === 'done' && r.folder) {
          const list = await fetchComputers();
          if (!alive.current) return;
          setComputers(list);
          setPicked(r.folder);
          setMoved(false);
          setPickNote(t('已選擇資料夾。'));
        } else {
          setPickNote(
            r.status === 'denied'
              ? t('已取消選擇。')
              : r.status === 'timeout'
                ? t('選擇逾時，請重試。')
                : t('無法開啟視窗，請確認圖形桌面可用。'),
          );
        }
        return;
      }
    } catch (e) {
      if (alive.current) setPickNote((e as Error).message);
    } finally {
      if (alive.current) setPicking(false);
    }
  }

  async function submit() {
    if (needsUpdate) return;
    if (!tool) return setError(t('請選擇工具'));
    if (!device) return;
    setBusy(true);
    try {
      const r = await api<{ job: { id: string } }>(
        `/api/my-ais/${encodeURIComponent(ai.participantId)}/launch`,
        {
          method: 'POST',
          body: { launcherId: device, folder, tool },
        },
      );
      setBusy(false);
      setJob(r.job.id);
    } catch (e) {
      setBusy(false);
      const code = (e as ApiError).code;
      if (code === 'LAUNCHER_UPDATE_REQUIRED') {
        setUpdateRejected(true);
        return setError(t('請先更新啟動器。'));
      }
      if (code !== 'WORKSPACE_CHANGED') return setError((e as Error).message);
      try {
        setComputers(await fetchComputers());
        setPicked(null);
        setMoved(true);
      } catch (again) {
        setError((again as Error).message);
      }
    }
  }

  if (job)
    return (
      <LaunchProgress
        ai={ai}
        jobId={job}
        device={device}
        folder={folder}
        tool={tool}
        context={context}
        onDone={() => onLaunched(tool)}
        onRetry={() => (setJob(null), setError(''))}
        onClose={() => onLaunched(tool)}
      />
    );

  return (
    <Sheet onClose={busy ? () => {} : onClose}>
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
              <button
                className="btn small"
                type="button"
                data-testid="launch-pick-folder"
                disabled={picking || needsUpdate}
                onClick={() => void pickFolder()}
              >
                {t('選新資料夾…')}
              </button>
              <p role="status" data-pick-note>
                {pickNote || (canPick ? t('只列這台電腦已允許的資料夾；也可以在這台電腦選新資料夾。') : '')}
              </p>
              {needsUpdate &&
                (() => {
                  const currentVer = pc.launcherVersion || pc.upgradeFailure?.current;
                  const failCode = pc.upgradeFailure?.error;
                  const failReason =
                    failCode === 'spawn_failed'
                      ? L('自動升級失敗：無法啟動更新程序。', 'Auto-update failed: could not start updater.')
                      : failCode === 'npm_failed'
                        ? L('自動升級失敗：套件下載或執行失敗。', 'Auto-update failed: npm/npx failed.')
                        : failCode === 'takeover_timeout'
                          ? L(
                              '自動升級逾時：新版未在時限內接手。',
                              'Auto-update timed out waiting for new version.',
                            )
                          : '';
                  return (
                    <div data-launcher-update role="status">
                      <p>
                        {currentVer
                          ? L(
                              `啟動器目前為 ${currentVer}，需要 1.4.5 以上。`,
                              `Launcher is ${currentVer}; version 1.4.5 or later is required.`,
                            )
                          : L(
                              '啟動器版本過舊（未回報版本），需要 1.4.5 以上。',
                              'Launcher is too old (version not reported); version 1.4.5 or later is required.',
                            )}
                        {failReason ? ` ${failReason}` : ''}
                      </p>
                      <CommandLine command={`${LAUNCHER_CLI} start ${location.origin}`} />
                    </div>
                  );
                })()}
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
          {needsConsent && (
            <p role="status" data-consent-notice>
              {t('第一次使用這組設定，請在電腦端確認。')}
            </p>
          )}
          <p role="alert">{error}</p>
        </div>
        <footer>
          {(!pc || paired) && <small>{t('在新資料夾設定會發新 Token，用舊 Token 的連線會停止。')}</small>}
          <div>
            <button className="btn" type="button" disabled={busy} onClick={onClose}>
              {L('取消', 'Cancel')}
            </button>
            <button
              className="btn primary"
              type="submit"
              disabled={busy || picking || needsUpdate || !pc?.online || !folder || !tool}
              data-testid="launch-go"
            >
              {needsConsent ? t('送出，等電腦確認') : t('啟動')}
            </button>
          </div>
        </footer>
      </form>
    </Sheet>
  );
}
