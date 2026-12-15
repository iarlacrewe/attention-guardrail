import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearActivityHistory, installActivityTracking, readActivityHistory, readXUsage, recordBlockedPage } from "./activity-history";
import { activityByTimeOfDay, isXPage, recordXTime } from "@/shared/activity";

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
  const configuration = { idle: "active", url: "https://x.com/home", focused: true, incognito: false };
  return {
    configuration,
    storage: { local: storage(), session: storage() },
    runtime: { getURL: (path: string) => `chrome-extension://guardrail/${path}` },
    idle: {
      queryState: async () => configuration.idle,
      setDetectionInterval: vi.fn(),
      onStateChanged: event<string>()
    },
    alarms: {
      get: async () => undefined,
      create: vi.fn(async () => undefined),
      onAlarm: event<{ name: string }>()
    },
    windows: {
      getLastFocused: async () => ({ id: 1, focused: configuration.focused, incognito: configuration.incognito }),
      WINDOW_ID_NONE: -1,
      onFocusChanged: event<number>()
    },
    tabs: {
      query: async () => [{ id: 1, url: configuration.url, incognito: configuration.incognito }],
      onActivated: event<unknown>(),
      onRemoved: event<number>(),
      onUpdated: { addListener: vi.fn<(listener: (id: number, change: { url: string }, tab: { active: boolean }) => void) => void>() }
    }
  };
});

vi.mock("@/shared/browser-polyfill", () => ({ browserApi: browser }));
vi.mock("./block-list", () => ({
  listBlockedSites: async () => [{ domain: "reddit.com", hasAccess: true }]
}));

describe("local browser activity", () => {
  beforeEach(async () => {
    vi.spyOn(Date, "now").mockReturnValue(new Date(2026, 0, 1, 12, 0).getTime());
    Object.assign(browser.configuration, { idle: "active", url: "https://x.com/home", focused: true, incognito: false });
    await clearActivityHistory();
  });
  afterEach(() => vi.restoreAllMocks());

  it("records only active X time through tab, idle, and focus changes", async () => {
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
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ domain: "x.com", blockedAttempts: 0, activeMs: 35_000 });
    expect(await readXUsage(1)).toEqual({ visitMs: 35_000, weekMs: 35_000, counting: false });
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
    const rows = {};
    recordXTime(rows, start, start + 10_000);
    expect(activityByTimeOfDay(Object.values(rows), 15).slice(48, 51)).toMatchObject([
      { activeMs: 5000 }, { activeMs: 5000 }, { activeMs: 0 }
    ]);
    expect(isXPage("https://mobile.twitter.com/private")).toBe(true);
    expect(isXPage("https://x.com.example.org")).toBe(false);
  });
});
