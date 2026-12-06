// 長期授權的到期日，一律用台北時間
const TAIPEI = 8 * 3600_000;
export const taipeiDate = (ms: number) => new Date(ms + TAIPEI).toISOString().slice(0, 10).replace(/-/g, '/');
export function quarterEnd(now: number) {
  const tw = new Date(now + TAIPEI);
  const next = Math.floor(tw.getUTCMonth() / 3) * 3 + 3;
  return Date.UTC(tw.getUTCFullYear(), next, 1) - TAIPEI - 1;
}
