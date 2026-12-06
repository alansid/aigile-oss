// QR Code：跟舊版一樣用到才載 qrcodejs（附 SRI）；載不到就顯示替代說明
import { useEffect, useRef, useState, type ReactNode } from 'react';

const SRC = 'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js';
const SRI = 'sha512-CNgIRecGo7nphbeZ04Sc13ka07paqdeTu0WR1IM4kNcpmBAUSHSQX0FslNhTDadL4O5SAGapGt4FodqL8My0mA==';

type QrCtor = new (el: HTMLElement, options: { text: string; width: number; height: number }) => unknown;
const ctor = () => (window as unknown as { QRCode?: QrCtor }).QRCode;

let loading: Promise<void> | null = null;
function load() {
  if (ctor()) return Promise.resolve();
  loading ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SRC;
    script.integrity = SRI;
    script.crossOrigin = 'anonymous';
    script.onload = () => resolve();
    script.onerror = () => {
      loading = null;
      script.remove();
      reject(new Error('qr'));
    };
    document.head.append(script);
  });
  return loading;
}

export function QrCode({ text, size, fallback }: { text: string; size: number; fallback: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let gone = false;
    const el = box.current;
    load()
      .then(() => {
        const QR = ctor();
        if (gone || !el || !QR) return;
        el.replaceChildren();
        new QR(el, { text, width: size, height: size });
      })
      .catch(() => {
        if (!gone) setFailed(true);
      });
    return () => {
      gone = true;
    };
  }, [text, size]);
  return failed ? <>{fallback}</> : <div ref={box} className="qr" />;
}
