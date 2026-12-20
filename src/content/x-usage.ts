import { formatDuration, type XUsage } from "@/shared/activity";
import { browserApi } from "@/shared/browser-polyfill";
import type { DailyContext, RuntimeResponse } from "@/types/messages";
import type { DailyUsage, SessionSnapshot } from "@/types/session";

const PANEL_ATTR = "data-guardrail-usage";
const LABELS = {
  session: "Posts this session",
  daily: "Posts today",
  visit: "Time this visit",
  week: "Time this week"
};
type Metric = keyof typeof LABELS;

let panel: HTMLElement | null = null;
let primaryColumn: Element | null = null;
let compact: MediaQueryList | null = null;
let values: Partial<Record<Metric, HTMLElement>> = {};
let posts: { current: number; limit: number } | null = null;
let daily: { current: number; limit: number } | null = null;
let time: XUsage | null = null;
let sampledAt = 0;
let requestedAt = 0;
let timer: number | undefined;

export const X_USAGE_STYLE = `
  [${PANEL_ATTR}] {
    box-sizing: border-box;
    position: fixed;
    z-index: 2;
    top: 1rem;
    left: calc(50% + min(20rem, 50vw - 1rem) + 1.25rem);
    width: min(13rem, calc(50vw - 21.25rem - 1rem));
    padding: 1rem;
    border: 1px solid var(--guardrail-home-line);
    border-radius: 1.1rem;
    background: var(--guardrail-native-surface, Canvas);
    color: var(--guardrail-native-ink, CanvasText);
  }
  [${PANEL_ATTR}] dl { margin: 0; display: grid; gap: .8rem; }
  [${PANEL_ATTR}] dl > div { display: grid; gap: .15rem; }
  [${PANEL_ATTR}] dt { opacity: .72; font: 400 .75rem/1.2 var(--guardrail-native-font, system-ui, sans-serif); }
  [${PANEL_ATTR}] dd { margin: 0; font: 650 1rem/1.25 var(--guardrail-native-font, system-ui, sans-serif); font-variant-numeric: tabular-nums; }
  @media (max-width: 1040px) {
    [${PANEL_ATTR}] {
      position: sticky;
      inset: .35rem auto auto;
      width: 100%;
      margin-block: .35rem;
      padding: .5rem .7rem;
    }
    [${PANEL_ATTR}] dl { grid-template-columns: repeat(4, minmax(0, 1fr)); gap: .35rem; }
    [${PANEL_ATTR}] dt { font-size: .7rem; }
    [${PANEL_ATTR}] dd { font-size: .875rem; }
  }
`;

function setValue(metric: Metric, text: string): void {
  const value = values[metric];
  if (value && value.textContent !== text) value.textContent = text;
}

function render(): void {
  const extra = time?.counting && document.visibilityState === "visible" && document.hasFocus()
    ? Math.max(0, Math.min(5000, performance.now() - sampledAt)) : 0;
  setValue("session", posts ? `${posts.current} / ${posts.limit}` : "—");
  setValue("daily", daily ? daily.limit ? `${daily.current} / ${daily.limit}` : String(daily.current) : "—");
  setValue("visit", time ? formatDuration(time.visitMs + extra) : "—");
  setValue("week", time ? formatDuration(time.weekMs + extra) : "—");
}

async function updateTime(): Promise<void> {
  const target = panel;
  const request = performance.now();
  requestedAt = request;
  try {
    const response = await browserApi.runtime.sendMessage({ type: "guardrail:get-x-usage" }) as RuntimeResponse<XUsage>;
    if (target !== panel || requestedAt !== request || !response?.ok || !response.data) return;
    time = response.data;
    sampledAt = performance.now();
    render();
  } catch {
    // Keep the last sampled totals if the service worker is temporarily unavailable.
  }
}

function onVisibility(): void {
  if (document.visibilityState !== "visible") return;
  void updateTime();
}

function placePanel(): void {
  if (!panel || !primaryColumn) return;
  const parent = compact?.matches ? primaryColumn : document.body;
  if (panel.parentElement !== parent) parent.prepend(panel);
}

export function setXUsagePanel(primary: Element | null): void {
  primaryColumn = primary;
  if (!primary) {
    if (!panel) return;
    panel.remove();
    panel = null;
    values = {};
    time = null;
    compact?.removeEventListener("change", placePanel);
    compact = null;
    window.clearInterval(timer);
    timer = undefined;
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("focus", onVisibility);
    return;
  }
  if (!panel) {
    panel = document.createElement("section");
    compact = window.matchMedia("(max-width: 1040px)");
    compact.addEventListener("change", placePanel);
    panel.setAttribute(PANEL_ATTR, "");
    panel.setAttribute("aria-label", "X usage");
    const list = document.createElement("dl");
    for (const metric of Object.keys(LABELS) as Metric[]) {
      const item = document.createElement("div");
      const label = document.createElement("dt");
      label.textContent = LABELS[metric];
      const value = document.createElement("dd");
      value.dataset.metric = metric;
      values[metric] = value;
      item.append(label, value);
      list.append(item);
    }
    panel.append(list);
    timer = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      if (document.hasFocus() && performance.now() - requestedAt >= 4800) void updateTime();
      render();
    }, 1000);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onVisibility);
    void updateTime();
    render();
  }
  placePanel();
}

export function setXPostProgress(snapshot: SessionSnapshot | null, usage?: DailyUsage): void {
  if (snapshot) posts = { current: snapshot.stats.viewedCount, limit: snapshot.config.postLimit };
  if (daily && usage) daily.current = usage.global.postsViewed;
  render();
}

export function setXDailyProgress(context: DailyContext): void {
  daily = { current: context.usage.global.postsViewed, limit: context.limits.global.maxPosts };
  render();
}
