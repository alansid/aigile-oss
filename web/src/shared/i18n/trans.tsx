import type { ReactNode } from 'react';
import { t } from './index';

/** 一句裡有粗體或連結：整句一個 key，用 <0>…</0> 標位置，tags[0] 決定怎麼畫 */
export function Trans({
  k,
  vars,
  tags,
}: {
  k: string;
  vars?: Record<string, string>;
  tags: ((content: ReactNode) => ReactNode)[];
}) {
  // 先切開再填值：值是使用者的字，裡面就算有 <0> 也只當文字
  const parts = t(k).split(/<(\d)>(.*?)<\/\1>/);
  const fill = (s: string) => s.replace(/\{(\w+)\}/g, (all, key) => vars?.[key] ?? all);
  const out: ReactNode[] = [];
  for (let i = 0; i < parts.length; i += 3) {
    out.push(fill(parts[i]));
    if (i + 1 < parts.length) out.push(<span key={i}>{tags[Number(parts[i + 1])](fill(parts[i + 2]))}</span>);
  }
  return <>{out}</>;
}
