const MINUTE_MS = 60_000;
const BUCKET_MINUTES = 15;
const BUCKET_MS = BUCKET_MINUTES * MINUTE_MS;
const DAY_MS = 24 * 60 * MINUTE_MS;

interface ActivityCounts {
  blockedAttempts: number;
  activeMs: number;
}

export type ActivityRow = ActivityCounts & {
  timezoneOffset: number;
  domain: string;
} & ({ start: number } | { hour: number });

export type ActivityRows = Record<string, ActivityRow>;

export interface XUsage {
  visitMs: number;
  weekMs: number;
  counting: boolean;
}

export function isXPage(url: string | undefined): boolean {
  try {
    const page = new URL(url ?? "");
    return (page.protocol === "http:" || page.protocol === "https:") &&
      /(^|\.)(x|twitter)\.com$/i.test(page.hostname.replace(/\.$/, ""));
  } catch {
    return false;
  }
}

export function activityStart(row: ActivityRow): number {
  return "start" in row ? row.start : row.hour;
}

function getBucket(rows: ActivityRows, domain: string, at: number): ActivityCounts & { start: number } {
  const timezoneOffset = new Date(at).getTimezoneOffset();
  const localTime = at - timezoneOffset * MINUTE_MS;
  const start = at - ((localTime % BUCKET_MS + BUCKET_MS) % BUCKET_MS);
  const key = `quarter:${start}:${domain}`;
  const existing = rows[key];
  if (existing && "start" in existing) return existing;
  const bucket = { start, timezoneOffset, domain, blockedAttempts: 0, activeMs: 0 };
  rows[key] = bucket;
  return bucket;
}

export function recordBlockedAttempt(rows: ActivityRows, domain: string, at: number): void {
  getBucket(rows, domain, at).blockedAttempts += 1;
}

export function recordXTime(rows: ActivityRows, start: number, end: number): void {
  let cursor = start;
  while (cursor < end) {
    const row = getBucket(rows, "x.com", cursor);
    const through = Math.min(end, row.start + BUCKET_MS);
    row.activeMs += through - cursor;
    cursor = through;
  }
}

export function localWeekStart(at: number): number {
  const monday = new Date(at);
  monday.setDate(monday.getDate() - (monday.getDay() + 6) % 7);
  monday.setHours(0, 0, 0, 0);
  return monday.getTime();
}

export function activityByTimeOfDay(rows: ActivityRow[], minutes: 15 | 60): ActivityCounts[] {
  const bucketMs = minutes * MINUTE_MS;
  const totals = Array.from({ length: DAY_MS / bucketMs }, () => ({ activeMs: 0, blockedAttempts: 0 }));
  for (const row of rows) {
    const local = activityStart(row) - row.timezoneOffset * MINUTE_MS;
    const index = Math.floor(((local % DAY_MS + DAY_MS) % DAY_MS) / bucketMs);
    totals[index].activeMs += row.activeMs;
    totals[index].blockedAttempts += row.blockedAttempts;
  }
  return totals;
}

export function formatDuration(milliseconds: number): string {
  const seconds = Math.floor(milliseconds / 1000);
  if (milliseconds > 0 && seconds === 0) return "<1s";
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}
