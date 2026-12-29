import {
  activityStart, isXPage, localWeekStart, recordBlockedAttempt, recordSiteTime, screenTimeDomain,
  type ActivityRow, type ActivityRows, type XUsage
} from "@/shared/activity";
import { browserApi } from "@/shared/browser-polyfill";
import { STORAGE_KEYS } from "@/shared/constants";
import { BLOCKED_PAGE_PATH, normalizeDomain } from "@/shared/domains";
import { timelineStore } from "./timeline-store";
import { expireTimeline, readTimeline, recordTimeline, type Segment } from "./timeline";
import { listBlockedSites } from "./block-list";

const SESSION_KEY = "guardrail:activity-session";
const CHECKPOINT_ALARM = "guardrail:activity-checkpoint";
const IDLE_SECONDS = 5 * 60;
const MAX_CHECKPOINT_GAP_MS = 120_000;

interface ActivityHistory {
  rows: ActivityRows;
  session?: string;
  activeSince?: number;
  activeTabId?: number;
  activeDomain?: string;
  visits?: Record<number, number>;
  blockedDocuments?: Record<number, string>;
}

interface BlockedPageSender {
  documentId?: string;
  frameId?: number;
  url?: string;
  tab?: { id?: number; incognito?: boolean };
}

let queue: Promise<unknown> = Promise.resolve();
let session: Promise<string> | undefined;
let focusEventsReady = false;
let focusCheck: ReturnType<typeof setInterval> | undefined;

function serialize<T>(operation: () => Promise<T>): Promise<T> {
  const result = queue.then(operation, operation);
  queue = result.catch(() => undefined);
  return result;
}

function getSession(): Promise<string> {
  return session ??= (async () => {
    const data = await browserApi.storage.session.get(SESSION_KEY);
    if (typeof data[SESSION_KEY] === "string") return data[SESSION_KEY];
    const id = crypto.randomUUID();
    await browserApi.storage.session.set({ [SESSION_KEY]: id });
    return id;
  })().catch((error: unknown) => {
    session = undefined;
    throw error;
  });
}

async function readHistory(): Promise<ActivityHistory> {
  const [id, stored] = await Promise.all([getSession(), browserApi.storage.local.get(STORAGE_KEYS.activity)]);
  const data = stored[STORAGE_KEYS.activity] as ActivityHistory | undefined;
  if (data?.session !== id) return { session: id, rows: data?.rows ?? {} };
  // Before website tracking, every open segment belonged to X.
  if (data.activeSince !== undefined) data.activeDomain ??= "x.com";
  return data;
}

async function saveHistory(data: ActivityHistory): Promise<void> {
  await browserApi.storage.local.set({ [STORAGE_KEYS.activity]: data });
}

async function activeSite(): Promise<{ id: number; domain: string } | undefined> {
  const [window, idle] = await Promise.all([
    browserApi.windows.getLastFocused({ populate: true }),
    browserApi.idle.queryState(IDLE_SECONDS)
  ]);
  if (!window.focused || window.incognito || idle === "locked") return undefined;
  const tab = window.tabs?.find((candidate) => candidate.active);
  if (!tab || tab.incognito || typeof tab.id !== "number") return undefined;
  if (idle === "idle" && (!tab.audible || tab.mutedInfo?.muted)) return undefined;
  const domain = screenTimeDomain(tab.url);
  return domain ? { id: tab.id, domain } : undefined;
}

function closeTimeSegment(state: ActivityHistory, at: number): Segment | undefined {
  const { activeSince: since, activeDomain: domain } = state;
  // An old checkpoint may span suspend or OS clock changes.
  if (!domain || since === undefined || at <= since || at - since > MAX_CHECKPOINT_GAP_MS) return;
  recordSiteTime(state.rows, domain, since, at);
  if (domain === "x.com" && state.activeTabId !== undefined) {
    const visits = state.visits ??= {};
    visits[state.activeTabId] = (visits[state.activeTabId] ?? 0) + at - since;
  }
  return { domain, start: since, end: at };
}

// Chrome can skip the first focus loss if the worker starts with a window already focused.
function watchInitialFocus(counting: boolean): void {
  if (!counting || focusEventsReady) {
    clearInterval(focusCheck);
    focusCheck = undefined;
  } else if (focusCheck === undefined) {
    focusCheck = setInterval(() => {
      void browserApi.windows.getLastFocused().then((window) => {
        if (!window.focused && !focusEventsReady) refresh();
      }).catch(() => undefined);
    }, 1000);
  }
}

function refresh(allowActive = true, endedTabId?: number, removed = false): void {
  const at = Date.now();
  // Capture the focused tab before queued storage writes can delay a rapid switch.
  const snapshot = allowActive ? activeSite().catch(() => undefined) : undefined;
  void serialize(async () => {
    const [state, site] = await Promise.all([readHistory(), snapshot]);
    const next = removed && site?.id === endedTabId ? undefined : site;
    watchInitialFocus(!!next);
    const nextSince = next ? at : undefined;
    if (state.activeSince === nextSince && state.activeTabId === next?.id &&
        state.activeDomain === next?.domain && endedTabId === undefined) return;
    const segment = closeTimeSegment(state, at);
    state.activeSince = nextSince;
    state.activeTabId = next?.id;
    state.activeDomain = next?.domain;
    if (endedTabId !== undefined) {
      if (state.visits) delete state.visits[endedTabId];
      if (removed && state.blockedDocuments) delete state.blockedDocuments[endedTabId];
    }
    await saveHistory(state);
    if (segment) await recordTimeline(segment);
  }).catch(() => undefined);
}

export function installActivityTracking(): void {
  if (!browserApi.idle || !browserApi.alarms || !browserApi.windows) return;
  const ensureAlarm = async () => {
    if (!await browserApi.alarms.get(CHECKPOINT_ALARM)) {
      await browserApi.alarms.create(CHECKPOINT_ALARM, { periodInMinutes: 1 });
    }
  };

  browserApi.idle.setDetectionInterval(IDLE_SECONDS);
  browserApi.idle.onStateChanged.addListener((state) => refresh(state !== "locked"));
  focusEventsReady = false;
  watchInitialFocus(false);
  browserApi.windows.onFocusChanged.addListener((id) => {
    focusEventsReady = true;
    refresh(id !== browserApi.windows.WINDOW_ID_NONE);
  });
  browserApi.tabs.onActivated.addListener(() => refresh());
  browserApi.tabs.onRemoved.addListener((id) => refresh(true, id, true));
  browserApi.tabs.onReplaced?.addListener((_, id) => refresh(true, id, true));
  browserApi.tabs.onUpdated.addListener((id, change, tab) => {
    if (!change.url) {
      if (tab.active && (change.audible !== undefined || change.mutedInfo)) refresh();
      return;
    }
    const leftX = !isXPage(change.url);
    if (tab.active) refresh(true, leftX ? id : undefined);
    else if (leftX) {
      void serialize(async () => {
        const state = await readHistory();
        if (!state.visits?.[id]) return;
        delete state.visits[id];
        await saveHistory(state);
      }).catch(() => undefined);
    }
  });
  const prune = () => void serialize(() => expireTimeline(Date.now())).catch(() => undefined);
  let today = new Date(Date.now()).toDateString();
  prune();
  browserApi.alarms.onAlarm.addListener(({ name }) => {
    if (name !== CHECKPOINT_ALARM) return;
    refresh();
    const day = new Date(Date.now()).toDateString();
    if (day !== today) prune();
    today = day;
  });

  void ensureAlarm().catch(() => undefined);
  refresh();
}

export function recordBlockedPage(sender: BlockedPageSender): Promise<void> {
  const { documentId, frameId, tab, url } = sender;
  if (!documentId || frameId !== 0 || tab?.incognito || typeof tab?.id !== "number" || !url) {
    return Promise.resolve();
  }
  const blockedPage = browserApi.runtime.getURL(BLOCKED_PAGE_PATH);
  if (!url.startsWith(`${blockedPage}?`)) return Promise.resolve();
  const supplied = new URL(url).searchParams.get("domain");
  const domain = normalizeDomain(supplied ?? "");
  if (!domain || domain !== supplied) return Promise.resolve();

  const { id } = tab;
  const at = Date.now();
  return serialize(async () => {
    const [state, rules] = await Promise.all([readHistory(), listBlockedSites()]);
    if (!rules.some((rule) => rule.domain === domain && rule.hasAccess)) return;
    const documents = state.blockedDocuments ??= {};
    if (documents[id] === documentId) return;
    documents[id] = documentId;
    recordBlockedAttempt(state.rows, domain, at);
    await saveHistory(state);
  });
}

function sortedRows(state: ActivityHistory): ActivityRow[] {
  return Object.values(state.rows).sort((a, b) => activityStart(a) - activityStart(b) || a.domain.localeCompare(b.domain));
}

export function exportActivity() {
  return serialize(async () => {
    const state = await readHistory();
    const now = Date.now();
    const current = closeTimeSegment(state, now);
    const timeline = await readTimeline(now, current);
    return { version: 1, exportedAt: new Date(now).toISOString(), activity: sortedRows(state), timeline };
  });
}

export function readActivityHistory(): Promise<ActivityRow[]> {
  return serialize(async () => {
    const state = await readHistory();
    closeTimeSegment(state, Date.now());
    return sortedRows(state);
  });
}

export function readXUsage(tabId: number): Promise<XUsage> {
  return serialize(async () => {
    const state = await readHistory();
    const at = Date.now();
    closeTimeSegment(state, at);
    const monday = localWeekStart(at);
    const weekMs = Object.values(state.rows).reduce((total, row) =>
      total + (row.domain === "x.com" && activityStart(row) >= monday && activityStart(row) <= at ? row.activeMs : 0), 0);
    return {
      visitMs: state.visits?.[tabId] ?? 0,
      weekMs,
      counting: state.activeTabId === tabId && state.activeDomain === "x.com"
    };
  });
}

export function clearActivityHistory(): Promise<void> {
  const at = Date.now();
  return serialize(async () => {
    const state = await readHistory();
    await timelineStore.clear();
    await saveHistory({
      ...state,
      rows: {},
      visits: {},
      activeSince: state.activeSince === undefined ? undefined : at
    });
  });
}
