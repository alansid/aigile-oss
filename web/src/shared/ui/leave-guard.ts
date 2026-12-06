// 有未儲存的變更時，離開這一頁（站內換頁、關分頁）先問一次（舊版 permLeave＋beforeunload）
// BrowserRouter 沒有 useBlocker，所以在 active 期間包住 navigator 的 push／replace
import { useContext, useEffect, useRef } from 'react';
import { UNSAFE_NavigationContext, type To } from 'react-router-dom';

type Go = (to: To, ...rest: unknown[]) => void;
interface Nav {
  push: Go;
  replace: Go;
}

const pathOf = (to: To) => (typeof to === 'string' ? to.split(/[?#]/)[0] : to.pathname);

/** 回傳解除用的函式 */
function intercept(nav: Nav, ask: () => Promise<boolean>) {
  const { push, replace } = nav;
  const guard =
    (original: Go): Go =>
    (to, ...rest) => {
      const path = pathOf(to);
      if (!path || path === location.pathname) return original.call(nav, to, ...rest);
      void ask().then(ok => {
        if (ok) original.call(nav, to, ...rest);
      });
    };
  nav.push = guard(push);
  nav.replace = guard(replace);
  const unload = (e: BeforeUnloadEvent) => {
    e.preventDefault();
    e.returnValue = '';
  };
  window.addEventListener('beforeunload', unload);
  return () => {
    nav.push = push;
    nav.replace = replace;
    window.removeEventListener('beforeunload', unload);
  };
}

export function useLeaveGuard(active: boolean, ask: () => Promise<boolean>) {
  const { navigator } = useContext(UNSAFE_NavigationContext);
  const askRef = useRef(ask);
  useEffect(() => {
    askRef.current = ask;
  });
  useEffect(() => {
    if (!active) return;
    return intercept(navigator as unknown as Nav, () => askRef.current());
  }, [active, navigator]);
}
