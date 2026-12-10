// 切換專案選單的一列：名稱（搜尋時符合的字標出來）＋要你處理幾件
import { L } from '../../shared/i18n';
import { splitMatch } from './project-switcher-logic';

export function SwitcherRow({ label, count, query = '' }: { label: string; count?: number; query?: string }) {
  const [before, hit, after] = splitMatch(label, query);
  return (
    <>
      <span className="ps-name">
        {before}
        {hit && <mark className="ps-hit">{hit}</mark>}
        {after}
      </span>
      {!!count && (
        <span className="ps-count" aria-label={L(`要你處理 ${count} 件`, `${count} need you`)}>
          {count}
        </span>
      )}
    </>
  );
}
