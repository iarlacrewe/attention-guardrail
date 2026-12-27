import { timelineStore, type TimelineDay } from "./timeline-store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearActivityHistory, exportActivity, installActivityTracking, readActivityHistory, readXUsage, recordBlockedPage } from "./activity-history";
import { activityByTimeOfDay, isXPage, recordSiteTime, screenTimeBySite, screenTimeDomain, type ActivityRows } from "@/shared/activity";

type TabChange = { url?: string; audible?: boolean; mutedInfo?: { muted: boolean } };
type UpdateListener = (id: number, change: TabChange, tab: { active: boolean }) => void;

const browser = vi.hoisted(() => {
  const event = <T>() => {
    let listener: ((value: T) => void) | undefined;
    return { addListener: (value: (value: T) => void) => { listener = value; }, emit: (value: T) => listener?.(value) };
  };
  const storage = () => {
    const values: Record<string, unknown> = {};
    return {
      get: async (key: string) => ({ [key]: structuredClone(values[key]) }),
      set: async (data: Record<string, unknown>) => { Object.assign(values, structuredClone(data)); }
    };
  };
  const defaults = {
    tabId: 1, idle: "active", url: "https://x.com/home", focused: true, incognito: false,
    audible: false, muted: false
  };
  const configuration = { ...defaults };
  return {
    defaults, configuration,
    storage: { local: storage(), session: storage() },
    runtime: { getURL: (path: string) => `chrome-extension://guardrail/${path}` },
    idle: {
      queryState: vi.fn(async () => configuration.idle),
      setDetectionInterval: vi.fn(),
      onStateChanged: event<string>()
    },
    alarms: {
      get: async () => undefined,
      create: vi.fn(async () => undefined),
      onAlarm: event<{ name: string }>()
    },
    windows: {
      getLastFocused: async () => ({
        id: 1, focused: configuration.focused, incognito: configuration.incognito,
        tabs: [{
          id: configuration.tabId, active: true, url: configuration.url, incognito: configuration.incognito,
          audible: configuration.audible, mutedInfo: { muted: configuration.muted }
        }]
      }),
      WINDOW_ID_NONE: -1,
      onFocusChanged: event<number>()
    },
    tabs: {
      onActivated: event<unknown>(),
      onRemoved: event<number>(),
      onUpdated: { addListener: vi.fn<(listener: UpdateListener) => void>() }
    }
  };
});

vi.mock("./timeline-store", () => {
  const days = new Map<number, TimelineDay>();
  return {
    timelineStore: {
      get: async (day: number) => structuredClone(days.get(day) ?? { day, domains: [], spans: [] }),
      put: async (data: TimelineDay) => days.set(data.day, structuredClone(data)),
      all: async () => structuredClone([...days.values()]),
      clear: async () => days.clear(),
      expireBefore: async (cutoff: number) => {
        for (const day of days.keys()) if (day < cutoff) days.delete(day);
      }
    }
  };
});

vi.mock("@/shared/browser-polyfill", () => ({ browserApi: browser }));
vi.mock("./block-list", () => ({
  listBlockedSites: async () => [{ domain: "reddit.com", hasAccess: true }]
}));

describe("local browser activity", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    vi.spyOn(Date, "now").mockReturnValue(new Date(2026, 0, 1, 12, 0).getTime());
    Object.assign(browser.configuration, browser.defaults);
    await browser.storage.local.set({ "guardrail:activity": undefined });
    await timelineStore.clear();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("records focused website time through tab, idle, and focus changes", async () => {
    const start = Date.now();
    function at(seconds: number) {
      vi.mocked(Date.now).mockReturnValue(start + seconds * 1000);
    }
    installActivityTracking();
    await readActivityHistory();
    at(15);
    browser.configuration.url = "https://example.com/private/path?query=hidden";
    browser.tabs.onActivated.emit(undefined);
    await readActivityHistory();
    at(30);
    browser.configuration.url = "https://twitter.com/home";
    browser.tabs.onActivated.emit(undefined);
    await readActivityHistory();
    at(40);
    browser.configuration.idle = "idle";
    browser.idle.onStateChanged.emit("idle");
    await readActivityHistory();
    at(80);
    browser.configuration.idle = "active";
    browser.idle.onStateChanged.emit("active");
    await readActivityHistory();
    at(90);
    browser.configuration.focused = false;
    browser.windows.onFocusChanged.emit(-1);
    await readActivityHistory();
    at(125);

    const rows = await readActivityHistory();
    expect(rows).toMatchObject([
      { domain: "example.com", blockedAttempts: 0, activeMs: 15_000 },
      { domain: "x.com", blockedAttempts: 0, activeMs: 35_000 }
    ]);
    expect(await readXUsage(1)).toEqual({ visitMs: 35_000, weekMs: 35_000, counting: false });
  });

  it("keeps counting past five minutes without input while the focused tab plays sound", async () => {
    const start = Date.now();
    const config = browser.configuration;
    config.url = "https://video.example.org/watch";
    installActivityTracking();
    expect(browser.idle.setDetectionInterval).toHaveBeenCalledWith(300);
    expect(browser.idle.queryState).toHaveBeenCalledWith(300);
    const [update] = browser.tabs.onUpdated.addListener.mock.lastCall!;
    const at = (seconds: number) => vi.mocked(Date.now).mockReturnValue(start + seconds * 1000);
    for (let minute = 1; minute <= 4; minute++) {
      at(minute * 60);
      browser.alarms.onAlarm.emit({ name: "guardrail:activity-checkpoint" });
    }
    at(290);
    config.audible = true;
    update(1, { audible: true }, { active: true });
    at(300);
    config.idle = "idle";
    browser.idle.onStateChanged.emit("idle");
    at(360);
    browser.alarms.onAlarm.emit({ name: "guardrail:activity-checkpoint" });
    at(370);
    config.muted = true;
    update(1, { mutedInfo: { muted: true } }, { active: true });
    at(380);
    expect(await readActivityHistory()).toMatchObject([{ domain: "video.example.org", activeMs: 370_000 }]);
    config.muted = false;
    update(1, { mutedInfo: { muted: false } }, { active: true });
    at(390);
    config.audible = false;
    update(1, { audible: false }, { active: true });
    at(410);
    expect(await readActivityHistory()).toMatchObject([{ activeMs: 380_000 }]);
    config.audible = true;
    update(1, { audible: true }, { active: true });
    at(415);
    expect(await readActivityHistory()).toMatchObject([{ activeMs: 385_000 }]);
  });

  it("excludes background audio, unfocused windows, private tabs and screen lock even during playback", async () => {
    const start = Date.now();
    const config = browser.configuration;
    config.idle = "idle";
    installActivityTracking();
    const [update] = browser.tabs.onUpdated.addListener.mock.lastCall!;
    update(2, { audible: true }, { active: false });
    vi.mocked(Date.now).mockReturnValue(start + 5000);
    expect(await readActivityHistory()).toEqual([]);
    config.audible = true;
    update(1, { audible: true }, { active: true });
    vi.mocked(Date.now).mockReturnValue(start + 15000);
    config.idle = "locked";
    browser.idle.onStateChanged.emit("locked");
    browser.alarms.onAlarm.emit({ name: "guardrail:activity-checkpoint" });
    vi.mocked(Date.now).mockReturnValue(start + 25000);
    config.idle = "idle";
    config.focused = false;
    browser.windows.onFocusChanged.emit(-1);
    update(1, { audible: true }, { active: true });
    vi.mocked(Date.now).mockReturnValue(start + 35000);
    config.focused = true;
    config.incognito = true;
    browser.windows.onFocusChanged.emit(2);
    vi.mocked(Date.now).mockReturnValue(start + 45000);
    expect(await readXUsage(1)).toEqual({ visitMs: 10000, weekMs: 10000, counting: false });
    expect((await exportActivity()).timeline).toMatchObject([{ domain: "x.com", activeMs: 10000 }]);
  });

  it("stops audible playback time when Chrome omits the first focus loss", async () => {
    const start = Date.now();
    const config = browser.configuration;
    config.idle = "idle";
    config.audible = true;
    installActivityTracking();
    await readActivityHistory();
    expect(vi.getTimerCount()).toBe(1);
    config.focused = false;
    vi.mocked(Date.now).mockReturnValue(start + 1000);
    await vi.advanceTimersByTimeAsync(1000);
    vi.mocked(Date.now).mockReturnValue(start + 30_000);
    expect(await readXUsage(1)).toMatchObject({ visitMs: 1000, counting: false });
    expect(vi.getTimerCount()).toBe(0);
    config.focused = true;
    browser.windows.onFocusChanged.emit(1);
    vi.mocked(Date.now).mockReturnValue(start + 32_000);
    expect(await readXUsage(1)).toMatchObject({ visitMs: 3000, counting: true });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("counts a muted tab during recent input and resumes a silent idle tab on input", async () => {
    const start = Date.now();
    const config = browser.configuration;
    config.muted = true;
    config.audible = true;
    installActivityTracking();
    vi.mocked(Date.now).mockReturnValue(start + 10_000);
    config.idle = "idle";
    browser.idle.onStateChanged.emit("idle");
    vi.mocked(Date.now).mockReturnValue(start + 20_000);
    expect(await readXUsage(1)).toEqual({ visitMs: 10000, weekMs: 10000, counting: false });
    config.audible = false;
    config.idle = "active";
    browser.idle.onStateChanged.emit("active");
    vi.mocked(Date.now).mockReturnValue(start + 25_000);
    expect(await readXUsage(1)).toEqual({ visitMs: 15000, weekMs: 15000, counting: true });
  });

  it("attributes rapid navigation and tab switches to the correct sites without counting private or internal pages", async () => {
    const start = Date.now();
    const config = browser.configuration;
    config.url = "https://www.example.org/start";
    installActivityTracking();
    const [navigate] = browser.tabs.onUpdated.addListener.mock.lastCall!;
    vi.mocked(Date.now).mockReturnValue(start + 3000);
    config.url = "https://docs.example.org/page";
    navigate(1, { url: config.url }, { active: true });
    vi.mocked(Date.now).mockReturnValue(start + 5000);
    config.tabId = 2;
    config.url = "https://example.org/other";
    browser.tabs.onActivated.emit(undefined);
    vi.mocked(Date.now).mockReturnValue(start + 9000);
    config.incognito = true;
    browser.windows.onFocusChanged.emit(2);
    vi.mocked(Date.now).mockReturnValue(start + 15000);
    config.incognito = false;
    config.url = "chrome://settings";
    browser.windows.onFocusChanged.emit(1);
    vi.mocked(Date.now).mockReturnValue(start + 20000);
    expect(await readActivityHistory()).toMatchObject([
      { domain: "docs.example.org", activeMs: 2000 },
      { domain: "example.org", activeMs: 7000 }
    ]);
    expect(await readXUsage(2)).toEqual({ visitMs: 0, weekMs: 0, counting: false });
  });

  it("exports ordered visits without splitting checkpoints or adding time on repeated reads", async () => {
    const start = Date.now();
    const at = (seconds: number) => vi.mocked(Date.now).mockReturnValue(start + seconds * 1000);
    installActivityTracking();
    at(60);
    browser.alarms.onAlarm.emit({ name: "guardrail:activity-checkpoint" });
    at(70);
    browser.configuration.url = "https://www.example.org/private?query=hidden";
    browser.tabs.onActivated.emit(undefined);
    at(75);
    browser.configuration.url = "https://x.com/home";
    browser.tabs.onActivated.emit(undefined);
    at(80);
    browser.windows.onFocusChanged.emit(-1);
    at(90);
    browser.windows.onFocusChanged.emit(1);
    at(93);
    const first = await exportActivity();
    expect(first.timeline.map(({ domain, activeMs }) => [domain, activeMs])).toEqual([
      ["x.com", 70_000], ["example.org", 5000], ["x.com", 5000], ["x.com", 3000]
    ]);
    expect(first.timeline[1]).toMatchObject({
      start: new Date(start + 70_000).toISOString(), end: new Date(start + 75_000).toISOString()
    });
    expect(JSON.stringify(first)).not.toMatch(/hidden|private|activeTabId|session/);
    expect(await exportActivity()).toEqual(first);
    at(95);
    browser.windows.onFocusChanged.emit(-1);
    expect((await exportActivity()).timeline[3].activeMs).toBe(5000);
    await clearActivityHistory();
    expect(await exportActivity()).toMatchObject({ activity: [], timeline: [] });
  });

  it("joins continuous visits across midnight and expires only the oldest day of detail", async () => {
    const start = new Date(2026, 0, 1, 23, 59, 50).getTime();
    vi.mocked(Date.now).mockReturnValue(start);
    installActivityTracking();
    vi.mocked(Date.now).mockReturnValue(start + 20_000);
    browser.windows.onFocusChanged.emit(-1);
    const before = await exportActivity();
    expect(before.timeline).toMatchObject([{ activeMs: 20_000 }]);
    expect(before.activity).toHaveLength(2);
    vi.mocked(Date.now).mockReturnValue(new Date(2026, 0, 91, 12).getTime());
    browser.configuration.focused = false;
    browser.alarms.onAlarm.emit({ name: "guardrail:activity-checkpoint" });
    await readActivityHistory();
    expect(await timelineStore.all()).toHaveLength(1);
    const after = await exportActivity();
    expect(after.timeline).toMatchObject([{ activeMs: 10_000, start: new Date(start + 10_000).toISOString() }]);
    expect(after.activity).toEqual(before.activity);
  });

  it("counts a checkpoint once and restarts the live segment when clearing history", async () => {
    const start = Date.now();
    browser.configuration.url = "https://example.com/";
    installActivityTracking();
    vi.mocked(Date.now).mockReturnValue(start + 60_000);
    browser.alarms.onAlarm.emit({ name: "guardrail:activity-checkpoint" });
    vi.mocked(Date.now).mockReturnValue(start + 65_000);
    expect(await readActivityHistory()).toMatchObject([{ domain: "example.com", activeMs: 65_000 }]);
    expect(await readActivityHistory()).toMatchObject([{ domain: "example.com", activeMs: 65_000 }]);
    await clearActivityHistory();
    vi.mocked(Date.now).mockReturnValue(start + 70_000);
    expect(await readActivityHistory()).toMatchObject([{ domain: "example.com", activeMs: 5000 }]);
    browser.alarms.onAlarm.emit({ name: "guardrail:activity-checkpoint" });
    vi.mocked(Date.now).mockReturnValue(start + 300_000);
    browser.alarms.onAlarm.emit({ name: "guardrail:activity-checkpoint" });
    expect(await readActivityHistory()).toMatchObject([{ domain: "example.com", activeMs: 5000 }]);
    expect((await exportActivity()).timeline).toMatchObject([{ activeMs: 5000 }]);
  });

  it("continues tracking totals after a timeline write fails and surfaces failed exports", async () => {
    const start = Date.now();
    installActivityTracking();
    vi.spyOn(timelineStore, "put").mockRejectedValueOnce(new Error("disk full"));
    vi.mocked(Date.now).mockReturnValue(start + 3000);
    browser.alarms.onAlarm.emit({ name: "guardrail:activity-checkpoint" });
    vi.mocked(Date.now).mockReturnValue(start + 6000);
    browser.windows.onFocusChanged.emit(-1);
    expect(await readActivityHistory()).toMatchObject([{ activeMs: 6000 }]);
    vi.spyOn(timelineStore, "all").mockRejectedValueOnce(new Error("unavailable"));
    await expect(exportActivity()).rejects.toThrow("unavailable");
    expect((await exportActivity()).timeline).toMatchObject([{ activeMs: 3000 }]);
  });

  it("ranks only active time and uses local calendar days across midnight", () => {
    const midnight = new Date(2026, 2, 9).getTime();
    const rows: ActivityRows = {};
    recordSiteTime(rows, "example.org", midnight - 5000, midnight + 1000);
    recordSiteTime(rows, "docs.example.org", midnight, midnight + 2000);
    recordSiteTime(rows, "old.example.org", new Date(2026, 2, 2).getTime(), new Date(2026, 2, 2).getTime() + 1000);
    const all = [...Object.values(rows), { hour: midnight, domain: "blocked.org", timezoneOffset: 0, blockedAttempts: 3, activeMs: 0 }];
    const now = midnight + 3000;
    expect(screenTimeBySite(all, "today", now)).toEqual([["docs.example.org", 2000], ["example.org", 1000]]);
    expect(screenTimeBySite(all, "yesterday", now)).toEqual([["example.org", 5000]]);
    expect(screenTimeBySite(all, "week", now)).toEqual([["example.org", 6000], ["docs.example.org", 2000]]);
    expect(screenTimeBySite(all, "all", now)).toHaveLength(3);
  });

  it("keeps only the hostname of web pages", () => {
    expect(screenTimeDomain("http://www.Example.com.:8080/path?q=hidden#secret")).toBe("example.com");
    expect(screenTimeDomain("https://localhost:3000")).toBe("localhost");
    expect(screenTimeDomain("https://mobile.twitter.com/home")).toBe("x.com");
    expect(screenTimeDomain("https://x.com.example.org")).toBe("x.com.example.org");
    for (const url of ["file:///tmp/test", "chrome-extension://id/blocked.html", "about:blank", "invalid"]) {
      expect(screenTimeDomain(url)).toBeUndefined();
    }
  });

  it("rejects messages from frames and unknown domains and deduplicates repeated reports", async () => {
    const sender = {
      tab: { id: 3 },
      frameId: 0,
      documentId: "blocked-document",
      url: "chrome-extension://guardrail/blocked/blocked.html?domain=reddit.com"
    };
    await recordBlockedPage({ ...sender, frameId: 1 });
    await recordBlockedPage({ ...sender, url: sender.url.replace("reddit", "unrelated") });
    await recordBlockedPage({ ...sender, url: sender.url.replace("chrome-extension://guardrail", "https://guardrail.example") });
    await recordBlockedPage(sender);
    await recordBlockedPage(sender);
    await recordBlockedPage({ ...sender, documentId: "second-navigation" });
    const rows = await readActivityHistory();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ domain: "reddit.com", blockedAttempts: 2, activeMs: 0 });
    await clearActivityHistory();
    await recordBlockedPage({ ...sender, documentId: "second-navigation" });
    expect(await readActivityHistory()).toEqual([]);
  });

  it("keeps the week's total when a visit ends and splits active time at the start of the week", async () => {
    const sunday = new Date(2026, 0, 4, 23, 59, 50).getTime();
    vi.mocked(Date.now).mockReturnValue(sunday);
    installActivityTracking();
    await readActivityHistory();

    vi.mocked(Date.now).mockReturnValue(sunday + 30_000);
    expect(await readXUsage(1)).toEqual({ visitMs: 30_000, weekMs: 20_000, counting: true });

    const [navigate] = browser.tabs.onUpdated.addListener.mock.lastCall!;
    const tab = { active: true };
    browser.configuration.url = "https://example.com/";
    navigate(1, { url: browser.configuration.url }, tab);
    expect(await readXUsage(1)).toEqual({ visitMs: 0, weekMs: 20_000, counting: false });

    browser.configuration.url = "https://x.com/home";
    navigate(1, { url: browser.configuration.url }, tab);
    await readActivityHistory();
    vi.mocked(Date.now).mockReturnValue(sunday + 32_000);
    expect(await readXUsage(1)).toEqual({ visitMs: 2000, weekMs: 22_000, counting: true });
  });

  it("splits at a local quarter-hour boundary and accepts only X and Twitter domain suffixes", () => {
    const start = new Date(2026, 0, 1, 12, 14, 55).getTime();
    const rows: ActivityRows = {};
    recordSiteTime(rows, "example.com", start, start + 10_000);
    expect(activityByTimeOfDay(Object.values(rows), 15).slice(48, 51)).toMatchObject([
      { activeMs: 5000 }, { activeMs: 5000 }, { activeMs: 0 }
    ]);
    expect(isXPage("https://mobile.twitter.com/private")).toBe(true);
    expect(isXPage("https://x.com.example.org")).toBe(false);
  });
});
