export const HOUR_MS = 60 * 60 * 1000;

export interface ActivityRow {
  hour: number;
  timezoneOffset: number;
  domain: string;
  blockedAttempts: number;
  activeMs: number;
}

export type ActivityRows = Record<string, ActivityRow>;

export function isXPage(url: string | undefined): boolean {
  try {
    const page = new URL(url ?? "");
    return (page.protocol === "http:" || page.protocol === "https:") &&
      /(^|\.)(x|twitter)\.com$/i.test(page.hostname.replace(/\.$/, ""));
  } catch {
    return false;
  }
}

function getHour(rows: ActivityRows, domain: string, at: number): ActivityRow {
  const date = new Date(at);
  const hour = at - date.getMinutes() * 60_000 - date.getSeconds() * 1000 - date.getMilliseconds();
  return rows[`${hour}:${domain}`] ??= {
    hour,
    timezoneOffset: date.getTimezoneOffset(),
    domain,
    blockedAttempts: 0,
    activeMs: 0
  };
}

export function recordBlockedAttempt(rows: ActivityRows, domain: string, at: number): void {
  getHour(rows, domain, at).blockedAttempts += 1;
}

export function recordXTime(rows: ActivityRows, start: number, end: number): void {
  let cursor = start;
  while (cursor < end) {
    const row = getHour(rows, "x.com", cursor);
    const through = Math.min(end, row.hour + HOUR_MS);
    row.activeMs += through - cursor;
    cursor = through;
  }
}

export function localHour(row: ActivityRow): string {
  const local = new Date(row.hour - row.timezoneOffset * 60_000).toISOString().slice(0, 16);
  const offset = Math.abs(row.timezoneOffset);
  const hours = String(Math.floor(offset / 60)).padStart(2, "0");
  const minutes = String(offset % 60).padStart(2, "0");
  return `${local}${row.timezoneOffset <= 0 ? "+" : "-"}${hours}:${minutes}`;
}

export function activityByTimeOfDay(rows: ActivityRow[]): Array<Pick<ActivityRow, "activeMs" | "blockedAttempts">> {
  const totals = Array.from({ length: 24 }, () => ({ activeMs: 0, blockedAttempts: 0 }));
  for (const row of rows) {
    const hour = new Date(row.hour - row.timezoneOffset * 60_000).getUTCHours();
    totals[hour].activeMs += row.activeMs;
    totals[hour].blockedAttempts += row.blockedAttempts;
  }
  return totals;
}

export function activityCsv(rows: ActivityRow[]): string {
  const entries = rows.map((row) => [
    localHour(row), new Date(row.hour).toISOString(), row.domain, row.blockedAttempts, row.activeMs / 1000
  ].join(","));
  return ["hour_local,hour_utc,domain,blocked_attempts,active_seconds", ...entries].join("\n");
}
