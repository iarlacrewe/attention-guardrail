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

function webHost(url: string | undefined): string | undefined {
  try {
    const page = new URL(url ?? "");
    if (page.protocol !== "http:" && page.protocol !== "https:") return undefined;
    return page.hostname.replace(/\.$/, "") || undefined;
  } catch {
    return undefined;
  }
}

function isXHost(host: string): boolean {
  return /(^|\.)(x|twitter)\.com$/.test(host);
}

export function isXPage(url: string | undefined): boolean {
  return isXHost(webHost(url) ?? "");
}

export function screenTimeDomain(url: string | undefined): string | undefined {
  const host = webHost(url);
  if (!host) return undefined;
  if (isXHost(host)) return "x.com";
  return host.replace(/^www\./, "");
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

export function recordSiteTime(rows: ActivityRows, domain: string, start: number, end: number): void {
  let cursor = start;
  while (cursor < end) {
    const row = getBucket(rows, domain, cursor);
    const through = Math.min(end, row.start + BUCKET_MS);
    row.activeMs += through - cursor;
    cursor = through;
  }
}

export function screenTimeBySite(rows: ActivityRow[], period: string, now: number): [string, number][] {
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const start = new Date(today);
  if (period === "yesterday") start.setDate(start.getDate() - 1);
  if (period === "week") start.setDate(start.getDate() - 6);
  const from = period === "all" ? -Infinity : start.getTime();
  const end = period === "yesterday" ? today.getTime() : Infinity;

  const sites = new Map<string, number>();
  for (const row of rows) {
    if (!row.activeMs) continue;
    const at = activityStart(row);
    if (at < from || at >= end || at > now) continue;
    sites.set(row.domain, (sites.get(row.domain) ?? 0) + row.activeMs);
  }
  return [...sites].sort(([a, first], [b, second]) => second - first || a.localeCompare(b));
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
