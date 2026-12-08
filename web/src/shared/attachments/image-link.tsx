import { useEffect, useState, type ReactNode } from 'react';
import { store, TOKEN_KEY, workspaceHeaders } from '../auth/store';

/** Bearer-authenticated image, opened through a short-lived local blob URL. */
export function ImageLink({
  src,
  name,
  className,
  children,
  thumbnail = true,
}: {
  src?: string;
  name: string;
  className?: string;
  children?: ReactNode;
  thumbnail?: boolean;
}) {
  const [state, setState] = useState<{ src?: string; url: string; failed: boolean }>({
    src,
    url: '',
    failed: !src,
  });
  if (state.src !== src) setState({ src, url: '', failed: !src });
  useEffect(() => {
    if (!src) return;
    let live = true;
    let url = '';
    const token = store.get(TOKEN_KEY);
    fetch(src, { headers: { ...workspaceHeaders(), ...(token ? { Authorization: `Bearer ${token}` } : {}) } })
      .then(res => (res.ok ? res.blob() : Promise.reject(new Error('image unavailable'))))
      .then(blob => {
        if (!live) return;
        if (!/^image\/(png|jpeg|webp)$/i.test(blob.type)) throw new Error('unsupported image type');
        url = URL.createObjectURL(blob);
        setState({ src, url, failed: false });
      })
      .catch(() => {
        if (live) setState({ src, url: '', failed: true });
      });
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [src]);
  if (!state.url)
    return (
      <span className={className} aria-busy={!state.failed}>
        {state.failed ? name : '…'}
      </span>
    );
  return (
    <a href={state.url} target="_blank" rel="noopener noreferrer" className={className} aria-label={name}>
      {thumbnail && <img src={state.url} alt="" />}
      {children}
    </a>
  );
}
