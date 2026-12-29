// Parse ISO date-only values in UTC so neither the host timezone nor DST can change arithmetic.
export const iso = (date: Date) => date.toISOString().slice(0, 10);
export const todayJST = (now = Date.now()) => iso(new Date(now + 9 * 3600000));
export const validDate = (s: string) =>
  /^20\d\d-\d\d-\d\d$/.test(s) && Number.isFinite(Date.parse(s)) && iso(new Date(s)) === s;

export function days(date: string, n: number) {
  return iso(new Date(Date.parse(date) + n * 86400000));
}

export function nextMonth(date: string) {
  const d = new Date(date);
  const day = d.getUTCDate();
  d.setUTCMonth(d.getUTCMonth() + 1, 1);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0));
  d.setUTCDate(Math.min(day, last.getUTCDate()));
  return iso(d);
}
