import { activityByTimeOfDay, formatDuration, screenTimeBySite, type ActivityRow } from "@/shared/activity";
import { browserApi } from "@/shared/browser-polyfill";
import { STORAGE_KEYS } from "@/shared/constants";
import type { RuntimeResponse } from "@/types/messages";

const status = document.querySelector<HTMLParagraphElement>("#activityStatus")!;
const exportButton = document.querySelector<HTMLButtonElement>("#exportActivity")!;
const clearButton = document.querySelector<HTMLButtonElement>("#clearActivity")!;
const charts = document.querySelector<HTMLDivElement>("#activityCharts")!;
const screenTime = document.querySelector<HTMLElement>("#screenTime")!;
const period = document.querySelector<HTMLDivElement>("#screenTimePeriod")!;
const total = document.querySelector<HTMLParagraphElement>("#screenTimeTotal")!;
const sites = document.querySelector<HTMLOListElement>("#screenTimeSites")!;
let history: ActivityRow[] = [];

function siteDuration(ms: number): string {
  const hours = Math.floor(ms / 3_600_000);
  return hours ? `${hours}h ${formatDuration(ms % 3_600_000)}` : formatDuration(ms);
}

function renderScreenTime(): void {
  const selected = period.querySelector<HTMLInputElement>("input:checked")!;
  const ranked = screenTimeBySite(history, selected.value, Date.now());
  const sum = ranked.reduce((ms, [, duration]) => ms + duration, 0);
  total.classList.toggle("has-time", sum > 0);
  total.textContent = sum ? siteDuration(sum) : "No screen time recorded";
  const list = document.createDocumentFragment();
  for (const [domain, duration] of ranked) {
    const item = document.createElement("li");
    const name = document.createElement("span");
    name.textContent = domain;
    const time = document.createElement("span");
    time.textContent = siteDuration(duration);
    const meter = document.createElement("div");
    meter.className = "meter";
    meter.setAttribute("aria-hidden", "true");
    const fill = document.createElement("span");
    fill.style.width = `${duration / sum * 100}%`;
    meter.append(fill);
    item.append(name, time, meter);
    list.append(item);
  }
  sites.replaceChildren(list);
}

period.addEventListener("change", renderScreenTime);

function clock(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  return `${String(hours).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

function renderChart(title: string, values: number[], minutes: 15 | 60, format: (value: number) => string): HTMLElement {
  const figure = document.createElement("figure");
  const caption = document.createElement("figcaption");
  caption.textContent = title;
  figure.append(caption);

  const maximum = Math.max(...values);
  const summary = document.createElement("p");
  summary.className = "activity-chart-readout";
  if (!maximum) {
    summary.textContent = "No activity recorded.";
    figure.append(summary);
    return figure;
  }

  const bars = document.createElement("div");
  bars.className = "activity-chart-bars";
  bars.setAttribute("role", "group");
  bars.setAttribute("aria-label", `${title} in ${minutes}-minute intervals`);
  bars.style.setProperty("--bar-count", String(values.length));

  const ticks = document.createElement("div");
  ticks.className = "activity-chart-hours";
  ticks.setAttribute("aria-hidden", "true");
  for (let hour = 0; hour <= 24; hour += 4) {
    const tick = document.createElement("span");
    tick.textContent = clock(hour * 60);
    ticks.append(tick);
  }

  let selected: HTMLButtonElement | null = null;
  const select = (button: HTMLButtonElement, label: string) => {
    selected?.removeAttribute("data-current");
    selected = button;
    button.setAttribute("data-current", "");
    summary.textContent = label;
  };

  values.forEach((value, index) => {
    const from = clock(index * minutes);
    const to = clock((index + 1) * minutes);
    const label = `${from}–${to} · ${format(value)}`;
    const column = document.createElement("button");
    column.type = "button";
    column.className = "activity-chart-bar";
    column.setAttribute("aria-label", label);
    if (!value) column.tabIndex = -1;
    const bar = document.createElement("span");
    bar.style.height = `${value / maximum * 100}%`;
    column.append(bar);
    column.addEventListener("pointerenter", () => select(column, label));
    column.addEventListener("focus", () => select(column, label));
    column.addEventListener("click", () => select(column, label));
    bars.append(column);
    if (!selected && value === maximum) select(column, label);
  });

  figure.append(summary, bars, ticks);
  return figure;
}

function renderCharts(rows: ActivityRow[], minutes: 15 | 60): HTMLElement[] {
  const totals = activityByTimeOfDay(rows, minutes);
  const x = activityByTimeOfDay(rows.filter((row) => row.domain === "x.com"), minutes);
  return [
    renderChart("Active time on X", x.map((bucket) => bucket.activeMs), minutes, formatDuration),
    renderChart("Blocked visits", totals.map((bucket) => bucket.blockedAttempts), minutes,
      (value) => `${value} ${value === 1 ? "visit" : "visits"}`)
  ];
}

async function loadActivity(): Promise<void> {
  const response = await browserApi.runtime.sendMessage({ type: "guardrail:get-activity" }) as RuntimeResponse<ActivityRow[]>;
  if (!response?.ok || !response.data) throw new Error(response?.error ?? "Could not read activity.");
  const rows = response.data;
  history = rows;
  renderScreenTime();
  screenTime.hidden = false;
  const chartRows = rows.filter((row) => row.domain === "x.com" || row.blockedAttempts);
  const current = chartRows.filter((row) => "start" in row);
  const legacy = chartRows.filter((row) => "hour" in row);
  charts.replaceChildren(...renderCharts(current, 15));
  if (legacy.length) {
    const details = document.createElement("details");
    const label = document.createElement("summary");
    label.textContent = "Earlier activity in hourly intervals";
    details.append(label, ...renderCharts(legacy, 60));
    charts.append(details);
  }
  charts.hidden = !chartRows.length;
  exportButton.disabled = !rows.length;
  clearButton.disabled = !rows.length;
  status.textContent = rows.length ? "" : "No activity recorded yet.";
}

function report(error: unknown): void {
  status.textContent = error instanceof Error ? error.message : "Could not read activity.";
}

async function downloadActivity(): Promise<void> {
  const response = await browserApi.runtime.sendMessage({ type: "guardrail:export-activity" }) as RuntimeResponse;
  if (!response?.ok || !response.data) throw new Error(response?.error ?? "Could not export activity.");
  const file = new Blob([JSON.stringify(response.data)], { type: "application/json" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = `attention-guardrail-activity-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

exportButton.addEventListener("click", () => {
  status.textContent = "";
  exportButton.disabled = true;
  void downloadActivity().catch(report).finally(() => { exportButton.disabled = !history.length; });
});

clearButton.addEventListener("click", () => {
  if (!window.confirm("Clear all screen time, website visits and blocked visits on this device?")) return;
  clearButton.disabled = true;
  const clear = async () => {
    const response = await browserApi.runtime.sendMessage({ type: "guardrail:clear-activity" }) as RuntimeResponse;
    if (!response?.ok) throw new Error(response?.error ?? "Could not clear activity.");
    await loadActivity();
    status.textContent = "Activity history cleared.";
  };
  void clear().catch((error: unknown) => {
    clearButton.disabled = false;
    report(error);
  });
});

if (browserApi.idle && browserApi.alarms) {
  const refresh = () => void loadActivity().catch(report);
  refresh();
  browserApi.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes[STORAGE_KEYS.activity] && !document.hidden) refresh();
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) refresh();
  });
} else {
  status.textContent = "Activity tracking is available in Chrome.";
}
