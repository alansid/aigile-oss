const DAY_MS = 24 * 60 * 60_000;
const TAIPEI_OFFSET = 8 * 60 * 60_000;
export const hasBatchStart = start => !!(start?.count || start?.schedule || start?.manual);

export function normalizeBatchStart(value, { check, humans }) {
  if (value == null) return null;
  check(typeof value === 'object' && !Array.isArray(value), 'Invalid batch start settings');
  const { count, schedule, manual } = value;
  check(count == null || (Number.isInteger(count) && count >= 1 && count <= 500), 'Batch size must be 1–500');
  check(manual == null || manual === 'lead' || humans.has(manual), 'Select who can start the batch');
  const result = { ...(count ? { count } : {}), ...(manual ? { manual } : {}) };
  if (schedule != null) {
    check(typeof schedule === 'object' && !Array.isArray(schedule), 'Invalid batch schedule');
    check(schedule.period === 'daily' || schedule.period === 'weekly', 'Choose daily or weekly batch schedule');
    check(typeof schedule.time === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(schedule.time), 'Batch schedule needs a valid time');
    const days = schedule.period === 'daily' ? [0, 1, 2, 3, 4, 5, 6] : schedule.days;
    check(Array.isArray(days) && days.length && days.every(d => Number.isInteger(d) && d >= 0 && d <= 6), 'Choose at least one weekday');
    result.schedule = { period: schedule.period, time: schedule.time, days: [...new Set(days)].sort((a, b) => a - b) };
  }
  return hasBatchStart(result) ? result : null;
}

// Time is displayed and configured in Taiwan time. Start at the first eligible
// slot even if a scheduled worker observes it minutes later.
export function nextBatchSlot(schedule, at, inclusive = true) {
  if (!schedule || !Number.isFinite(at)) return null;
  const local = at + TAIPEI_OFFSET;
  const dayStart = Math.floor(local / DAY_MS) * DAY_MS;
  const [hours, minutes] = schedule.time.split(':').map(Number);
  const startOffset = (hours * 60 + minutes) * 60_000;
  for (let n = 0; n <= 7; n++) {
    const day = dayStart + n * DAY_MS;
    if (!schedule.days.includes(new Date(day).getUTCDay())) continue;
    const slot = day + startOffset - TAIPEI_OFFSET;
    if (inclusive ? slot >= at : slot > at) return slot;
  }
  return null;
}

export function batchTrigger(start, activeJoins, now) {
  const at = activeJoins.map(x => Date.parse(x.at)).filter(Number.isFinite).sort((a, b) => a - b);
  if (!at.length) return null;
  const countAt = start.count ? at[start.count - 1] : null;
  const scheduledAt = start.schedule ? nextBatchSlot(start.schedule, at[0]) : null;
  const available = [['count', countAt], ['schedule', scheduledAt]]
    .filter(([, time]) => Number.isFinite(time) && time <= now).sort((a, b) => a[1] - b[1]);
  return available.length ? { reason: available[0][0], at: new Date(available[0][1]).toISOString() } : null;
}
