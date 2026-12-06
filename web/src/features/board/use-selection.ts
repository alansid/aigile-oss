// 清單勾選：清單變了就丟掉不在的
import { useState } from 'react';

export function useSelection(ids: string[]) {
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const selected = ids.filter(id => picked.has(id));
  return {
    selected,
    has: (id: string) => picked.has(id),
    all: ids.length > 0 && selected.length === ids.length,
    toggle: (id: string, on: boolean) =>
      setPicked(old => {
        const next = new Set(old);
        if (on) next.add(id);
        else next.delete(id);
        return next;
      }),
    setAll: (on: boolean) => setPicked(new Set(on ? ids : [])),
    clear: () => setPicked(new Set()),
  };
}
