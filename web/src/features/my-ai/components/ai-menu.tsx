// 「⋯」選單：常用／進階／停用與刪除，出現條件照舊版
import { L, t } from '../../../shared/i18n';
import { Menu, MenuItem, MenuSeparator } from '../../../shared/ui/menu';
import { tokenLevel } from '../ai-state';
import type { MyAiItem, Row } from '../types';
import { MenuIcon, type MenuIconName } from './menu-icons';

function Item({ act, icon, label, sub, tag, onAct }: ItemProps) {
  return (
    <MenuItem asChild onSelect={() => onAct(act)}>
      <button
        type="button"
        data-testid={`ai-menu-${act}`}
        data-act={act}
        className={act === 'delete' ? 'btn danger-outline' : ''}
      >
        <MenuIcon name={icon} />
        {sub ? (
          <span className="ma-mi-w">
            <span className="ma-mi-l">{label}</span>
            <small>{sub}</small>
          </span>
        ) : (
          <span className="ma-mi-l">{label}</span>
        )}
        {tag && <span className="pill-tag yellow ma-mi-tag">{tag}</span>}
      </button>
    </MenuItem>
  );
}
interface ItemProps {
  act: string;
  icon: MenuIconName;
  label: string;
  sub?: string;
  tag?: string;
  onAct: (act: string) => void;
}
const Group = ({ title }: { title: string }) => (
  <div className="ma-grp" aria-hidden="true">
    {title}
  </div>
);

export function AiMenu({ ai, row, now, canRun, onAct }: Props) {
  const active = ai.status === 'active';
  const local = active && !ai.cloud;
  const w = ai.launcher?.window;
  const canStop = active && w?.canStop && !w.stopping && row.btn?.[0] !== 'stop';
  const expired = tokenLevel(ai.expiresAt, now) === 'expired';
  const item = (act: string, icon: MenuIconName, label: string, sub?: string) => (
    <Item act={act} icon={icon} label={label} sub={sub} onAct={onAct} />
  );
  return (
    <Menu
      label={t('更多動作')}
      className="ma-menu"
      trigger={
        <button
          type="button"
          className="btn icon ma-more"
          data-testid="ai-more"
          aria-label={t('更多動作')}
          title={t('更多動作')}
        >
          ⋯
        </button>
      }
    >
      <Group title={t('常用')} />
      {item('edit', 'edit', t('編輯名稱、角色、專案'))}
      {active && ai.cloud && item('cloud-limit', 'gauge', t('每輪上限'))}
      {local && (
        <Item
          act="skills"
          icon="skills"
          label={t('技能')}
          tag={
            ai.skillsWaiting ? L(`${ai.skillsWaiting} 等你允許`, `${ai.skillsWaiting} waiting`) : undefined
          }
          onAct={onAct}
        />
      )}
      {canRun && item('local-change', 'monitor', t('換電腦或資料夾…'))}
      {canRun &&
        w &&
        ai.launcher?.registered &&
        ai.launcher.launcherOnline &&
        item('local-launch', 'monitor', L('啟動', 'Start'))}
      {canStop && item('stop', 'stop', t('停止視窗'), t('關掉正在跑的視窗，之後還能再啟動'))}
      {active &&
        w?.stopping &&
        w.online &&
        !w.now &&
        row.btn?.[0] !== 'stop-now' &&
        item('stop-now', 'stop', L('立刻關', 'Close now'))}
      {local &&
        !ai.forceStop?.state &&
        row.btn?.[0] !== 'force-stop' &&
        item(
          'force-stop',
          'stop',
          L('強制停止', 'Force stop'),
          L('不等收尾，停掉它的接入程式', 'Stops its connector without waiting to wrap up'),
        )}
      {local && row.btn?.[0] === 'force-stop' && item('how-stop', 'stop', L('怎麼停？', 'How to stop?'))}
      {ai.launchError && item('copy-diagnostic', 'copy', L('複製診斷', 'Copy diagnostics'))}
      {local && ai.launcher?.registered && item('logs', 'monitor', L('看最近 20 筆紀錄', 'Last 20 launches'))}
      {local && (
        <>
          <MenuSeparator asChild>
            <hr />
          </MenuSeparator>
          <Group title={t('進階')} />
          {item('reissue', 'key', t('重發 Token'))}
          {!expired && item('token', 'copy', t('只複製 Token'))}
          {item('conn', 'plug', L('手動接上', 'Connect manually'))}
          {canRun && ai.launcher?.registered && item('local-remove', 'monitorX', t('從這台電腦移除'))}
        </>
      )}
      <MenuSeparator asChild>
        <hr />
      </MenuSeparator>
      <Group title={t('停用與刪除')} />
      {active
        ? item('disable', 'pause', t('停用這隻 AI'), t('Token 失效、不能再接上，要重新啟用'))
        : item('enable', 'play', t('重新啟用'))}
      {item('delete', 'trash', t('刪除這隻 AI'))}
    </Menu>
  );
}
interface Props {
  ai: MyAiItem;
  row: Row;
  now: number;
  /** 這隻 AI 能「在電腦上跑」（啟用中、非雲端、工具支援） */
  canRun: boolean;
  onAct: (act: string) => void;
}
