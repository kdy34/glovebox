// Service dates are calendar dates in the user's time zone (CLAUDE.md: YYYY-MM-DD, not
// timestamps). T118: never take a date from toISOString(), which is the UTC date and is
// tomorrow for US users every evening.

const pad = (n: number) => String(n).padStart(2, '0');

/** The local calendar date (YYYY-MM-DD) of an instant: a Date or a server timestamp string. */
export function toLocalDate(d: Date | string): string {
  const x = typeof d === 'string' ? new Date(d) : d;
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
}

/** Today's local calendar date. */
export function todayLocal(now: Date = new Date()): string {
  return toLocalDate(now);
}
