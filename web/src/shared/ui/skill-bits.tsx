// 技能卡片與詳情共用的小元件（舊版 skIcon、SK_ST）
const ICON_BG = ['#e0f2fe', '#ede9fe', '#fef3c7', '#fee2e2', '#dcfce7', '#fce7f3'];

export function SkillIcon({ name }: { name: string }) {
  const sum = [...name].reduce((total, c) => total + c.charCodeAt(0), 0);
  return (
    <span className="sk-ic" style={{ background: ICON_BG[sum % ICON_BG.length] }} aria-hidden="true">
      {name[0]?.toUpperCase()}
    </span>
  );
}

const STATUS: Record<string, [string, string]> = {
  pending: ['等上架核准', 'yellow'],
  published: ['已上架', 'green'],
  rejected: ['已退回', 'red'],
  removed: ['已下架', 'grey'],
  superseded: ['舊版', 'grey'],
};
/** [中文字典鍵, 顏色] */
export const skillStatus = (status: string): [string, string] => STATUS[status] ?? [status, 'grey'];
