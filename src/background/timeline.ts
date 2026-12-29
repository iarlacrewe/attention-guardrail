import { timelineStore, type TimelineDay } from "./timeline-store";

const DAY = 86_400_000;
const RETENTION_DAYS = 90;

export interface Segment {
  domain: string;
  start: number;
  end: number;
}

// Use a fixed-width calendar key even when the local day spans 23 or 25 hours.
function dayKey(at: number): number {
  const local = new Date(at);
  return Date.UTC(local.getFullYear(), local.getMonth(), local.getDate());
}

export function expireTimeline(now: number): Promise<void> {
  return timelineStore.expireBefore(dayKey(now) - (RETENTION_DAYS - 1) * DAY);
}

export async function recordTimeline({ start, end, domain }: Segment): Promise<void> {
  while (start < end) {
    const midnight = new Date(start);
    midnight.setHours(24, 0, 0, 0);
    const until = Math.min(end, midnight.getTime());
    const data = await timelineStore.get(dayKey(start));
    append(data, domain, start, until);
    await timelineStore.put(data);
    start = until;
  }
}

function append({ day, domains, spans }: TimelineDay, domain: string, start: number, end: number): void {
  let site = domains.indexOf(domain);
  if (site < 0) site = domains.push(domain) - 1;
  const offset = new Date(start).getTimezoneOffset();
  const last = spans[spans.length - 1];
  if (last && day + last[0] + last[1] === start && last[2] === site && last[3] === offset) {
    last[1] += end - start;
  } else {
    spans.push([start - day, end - start, site, offset]);
  }
}

export async function readTimeline(now: number, current?: Segment) {
  await expireTimeline(now);
  const visits: (Segment & { timezoneOffset: number })[] = [];
  for (const { day, domains, spans } of await timelineStore.all()) {
    for (const [offset, duration, site, timezoneOffset] of spans) {
      const start = day + offset;
      visits.push({ domain: domains[site], start, end: start + duration, timezoneOffset });
    }
  }
  if (current) visits.push({ ...current, timezoneOffset: new Date(current.start).getTimezoneOffset() });
  const ordered: typeof visits = [];
  for (const visit of visits.sort((a, b) => a.start - b.start)) {
    const last = ordered[ordered.length - 1];
    if (last && last.domain === visit.domain && last.end === visit.start && last.timezoneOffset === visit.timezoneOffset) {
      last.end = visit.end;
    } else {
      ordered.push(visit);
    }
  }
  return ordered.map(({ domain, start, end, timezoneOffset }) => ({
    domain, start: new Date(start).toISOString(), end: new Date(end).toISOString(), activeMs: end - start, timezoneOffset
  }));
}
