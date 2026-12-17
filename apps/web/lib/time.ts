/** UTC time helpers for display. Times are unix seconds. */

const pad = (n: number) => String(n).padStart(2, "0");

/** "07:00" */
export function hhmm(t: number): string {
  const d = new Date(t * 1000);
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

/** "07:00:04" */
export function hhmmss(t: number): string {
  const d = new Date(t * 1000);
  return `${hhmm(t)}:${pad(d.getUTCSeconds())}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "9 Dec" */
export function dayMonth(t: number): string {
  const d = new Date(t * 1000);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/** "9 Dec, 07:00 UTC" */
export function stamp(t: number): string {
  return `${dayMonth(t)}, ${hhmm(t)} UTC`;
}

/** A duration in seconds as "45 s", "13 min", "2 h 5 min", "3 d 4 h". */
export function duration(s: number): string {
  const v = Math.max(0, Math.floor(s));
  if (v < 60) return `${v} s`;
  const m = Math.floor(v / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
  const d = Math.floor(h / 24);
  return h % 24 ? `${d} d ${h % 24} h` : `${d} d`;
}
