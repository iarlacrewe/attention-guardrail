import { activityStart, isXPage, localWeekStart, recordBlockedAttempt, recordXTime, type ActivityRow, type ActivityRows, type XUsage } from "@/shared/activity";
import { browserApi } from "@/shared/browser-polyfill";
import { BLOCKED_PAGE_PATH, normalizeDomain } from "@/shared/domains";
import { listBlockedSites } from "./block-list";

const HISTORY_KEY = "guardrail:activity";
const SESSION_KEY = "guardrail:activity-session";
const CHECKPOINT_ALARM = "guardrail:activity-checkpoint";
const IDLE_SECONDS = 60;
const MAX_CHECKPOINT_GAP_MS = 120_000;

interface ActivityHistory {
  rows: ActivityRows;
  session?: string;
  activeSince?: number;
  activeTabId?: number;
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
  const [id, stored] = await Promise.all([getSession(), browserApi.storage.local.get(HISTORY_KEY)]);
  const data = stored[HISTORY_KEY] as ActivityHistory | undefined;
  return data?.session === id ? data : { session: id, rows: data?.rows ?? {} };
}

async function saveHistory(data: ActivityHistory): Promise<void> {
  await browserApi.storage.local.set({ [HISTORY_KEY]: data });
}

async function activeXTab(): Promise<number | undefined> {
  const [window, idle] = await Promise.all([
    browserApi.windows.getLastFocused().catch(() => null),
    browserApi.idle.queryState(IDLE_SECONDS)
  ]);
  if (!window?.focused || window.incognito || typeof window.id !== "number" || idle !== "active") return undefined;
  const [tab] = await browserApi.tabs.query({ windowId: window.id, active: true });
  return tab && !tab.incognito && isXPage(tab.pendingUrl ?? tab.url) ? tab.id : undefined;
}

function closeTimeSegment(state: ActivityHistory, at: number): void {
  const since = state.activeSince;
  // An old checkpoint may span suspend or OS clock changes.
  if (since !== undefined && at > since && at - since <= MAX_CHECKPOINT_GAP_MS) {
    recordXTime(state.rows, since, at);
    if (state.activeTabId !== undefined) {
      const visits = state.visits ??= {};
      visits[state.activeTabId] = (visits[state.activeTabId] ?? 0) + at - since;
    }
  }
}

function refresh(allowActive = true, endedTabId?: number, removed = false): void {
  const at = Date.now();
  void serialize(async () => {
    const [state, tab] = await Promise.all([readHistory(), allowActive ? activeXTab() : undefined]);
    const activeTabId = tab === endedTabId ? undefined : tab;
    const nextSince = activeTabId === undefined ? undefined : at;
    if (state.activeSince === nextSince && state.activeTabId === activeTabId && endedTabId === undefined) return;
    closeTimeSegment(state, at);
    state.activeSince = nextSince;
    state.activeTabId = activeTabId;
    if (endedTabId !== undefined) {
      if (state.visits) delete state.visits[endedTabId];
      if (removed && state.blockedDocuments) delete state.blockedDocuments[endedTabId];
    }
    await saveHistory(state);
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
  browserApi.idle.onStateChanged.addListener((state) => refresh(state === "active"));
  browserApi.windows.onFocusChanged.addListener((id) => refresh(id !== browserApi.windows.WINDOW_ID_NONE));
  browserApi.tabs.onActivated.addListener(() => refresh());
  browserApi.tabs.onRemoved.addListener((id) => refresh(true, id, true));
  browserApi.tabs.onUpdated.addListener((id, change, tab) => {
    if (change.url && !isXPage(change.url)) refresh(true, id);
    else if (tab.active && (change.url || change.status === "loading")) refresh();
  });
  browserApi.alarms.onAlarm.addListener(({ name }) => {
    if (name === CHECKPOINT_ALARM) refresh();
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

export function readActivityHistory(): Promise<ActivityRow[]> {
  return serialize(async () => {
    const state = await readHistory();
    closeTimeSegment(state, Date.now());
    return Object.values(state.rows).sort((a, b) => activityStart(b) - activityStart(a) || a.domain.localeCompare(b.domain));
  });
}

export function readXUsage(tabId: number): Promise<XUsage> {
  return serialize(async () => {
    const state = await readHistory();
    const at = Date.now();
    closeTimeSegment(state, at);
    const monday = localWeekStart(at);
    const weekMs = Object.values(state.rows).reduce((total, row) =>
      total + (isXPage(`https://${row.domain}`) && activityStart(row) >= monday && activityStart(row) <= at ? row.activeMs : 0), 0);
    return { visitMs: state.visits?.[tabId] ?? 0, weekMs, counting: state.activeTabId === tabId };
  });
}

export function clearActivityHistory(): Promise<void> {
  const at = Date.now();
  return serialize(async () => {
    const state = await readHistory();
    await saveHistory({
      ...state,
      rows: {},
      visits: {},
      activeSince: state.activeSince === undefined ? undefined : at
    });
  });
}
