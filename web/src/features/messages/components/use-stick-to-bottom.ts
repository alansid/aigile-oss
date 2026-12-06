import { useCallback, useLayoutEffect, useRef } from 'react';

/** 打開對話捲到最新一則；有新的時，原本就在底部才跟著捲（照舊版） */
export function useStickToBottom(thread: string | null, count: number) {
  const ref = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  useLayoutEffect(() => {
    stick.current = true;
  }, [thread]);
  useLayoutEffect(() => {
    const list = ref.current;
    if (list && stick.current) list.scrollTop = list.scrollHeight;
  }, [thread, count]);
  const onScroll = useCallback(() => {
    const list = ref.current;
    if (list) stick.current = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
  }, []);
  return [ref, onScroll] as const;
}
