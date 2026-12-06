// Cloudflare Turnstile：伺服器有設 key 才載入。token 只能用一次
import { useCallback, useRef, useState } from 'react';
import { t } from '../i18n';

declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, options: Record<string, unknown>) => string;
      reset: (id: string) => void;
    };
  }
}
let loading: Promise<void> | null = null;
function load() {
  loading ??= new Promise<void>((ok, no) => {
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.onload = () => ok();
    script.onerror = () => {
      loading = null;
      no(new Error(t('人機驗證載入失敗，請檢查網路後重新整理')));
    };
    document.head.append(script);
  });
  return loading;
}

export function useTurnstile(siteKey: string | undefined) {
  const [shown, setShown] = useState(false);
  const [failed, setFailed] = useState('');
  const token = useRef('');
  const widget = useRef<string | null>(null);
  const box = useRef<HTMLDivElement>(null);

  const mount = useCallback(async () => {
    if (!siteKey) return;
    setShown(true);
    try {
      await load();
    } catch (e) {
      setFailed((e as Error).message);
      return;
    }
    if (!box.current || widget.current !== null) return;
    const clear = () => {
      token.current = '';
    };
    widget.current = window.turnstile!.render(box.current, {
      sitekey: siteKey,
      size: 'flexible',
      callback: (value: string) => {
        token.current = value;
      },
      'expired-callback': clear,
      'error-callback': clear,
    });
  }, [siteKey]);

  const reset = useCallback(() => {
    token.current = '';
    if (widget.current !== null) window.turnstile?.reset(widget.current);
  }, []);

  return { shown, failed, box, token, mount, reset };
}
