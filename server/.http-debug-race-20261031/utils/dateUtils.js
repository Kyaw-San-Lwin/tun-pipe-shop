const MYANMAR_OFFSET_MS = 6.5 * 60 * 60 * 1000;

export function toUtcDateTimeString(year, month, day, hours = 0, minutes = 0, seconds = 0) {
  return new Date(
    Date.UTC(year, month, day, hours, minutes, seconds) - MYANMAR_OFFSET_MS,
  )
    .toISOString()
    .slice(0, 19)
    .replace("T", " ");
}

// All returned strings are UTC instants formatted for MySQL DATETIME columns.
// A Myanmar business day is [Myanmar 00:00, next Myanmar 00:00), i.e. UTC
// [previous-day 17:30, current-day 17:30). Callers must use >= start AND < end.
export function getMyanmarTodayRange(now = Date.now()) {
  const myanmarTimestamp = now + MYANMAR_OFFSET_MS;
  const date = new Date(myanmarTimestamp);

  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  const day = date.getUTCDate();

  return {
    start: toUtcDateTimeString(year, month, day),
    end: toUtcDateTimeString(year, month, day + 1),
  };
}

export function getMyanmarDateISO(now = Date.now()) {
  const myanmarTimestamp = now + MYANMAR_OFFSET_MS;
  const date = new Date(myanmarTimestamp);

  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

// Myanmar business weeks start at Sunday 00:00 Myanmar time.
export function getMyanmarWeekStart(now = Date.now()) {
  const myanmarTimestamp = now + MYANMAR_OFFSET_MS;
  const date = new Date(myanmarTimestamp);

  const dayOfWeek = date.getUTCDay();
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  const day = date.getUTCDate() - dayOfWeek;

  return toUtcDateTimeString(year, month, day);
}

export function getMyanmarMonthStart(now = Date.now()) {
  const myanmarTimestamp = now + MYANMAR_OFFSET_MS;
  const date = new Date(myanmarTimestamp);

  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();

  return toUtcDateTimeString(year, month, 1);
}
