import { useEffect, useState } from 'react';
import type { Row } from '../types';

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

/** 停止倒數、連上等待的秒數：每秒更新 */
function Counter({ until, since }: { until?: string; since?: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = until
    ? Math.max(0, Math.ceil((Date.parse(until) - now) / 1000))
    : Math.max(0, Math.floor((now - (since ?? now)) / 1000));
  return <span>{clock(seconds)}</span>;
}
export function Status({ row }: { row: Row }) {
  return (
    <span className={`ma-st ${row.dot}`} role="status" data-testid="ai-status">
      <span className="dot" aria-hidden="true" />
      <span className="ma-st-t">{row.text}</span>
      {row.until && (
        <>
          {' '}
          <Counter until={row.until} />
        </>
      )}
      {row.since !== undefined && (
        <>
          {' '}
          <Counter since={row.since} />
        </>
      )}
      {row.sub && <span className="ma-st-s">{row.sub}</span>}
    </span>
  );
}
