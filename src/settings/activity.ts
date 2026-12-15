import { activityByTimeOfDay, formatDuration, type ActivityRow } from "@/shared/activity";
import { browserApi } from "@/shared/browser-polyfill";
import type { RuntimeResponse } from "@/types/messages";

const status = document.querySelector<HTMLParagraphElement>("#activityStatus")!;
const clearButton = document.querySelector<HTMLButtonElement>("#clearActivity")!;
const charts = document.querySelector<HTMLDivElement>("#activityCharts")!;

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
  return [
    renderChart("Active time on X", totals.map((bucket) => bucket.activeMs), minutes, formatDuration),
    renderChart("Blocked visits", totals.map((bucket) => bucket.blockedAttempts), minutes,
      (value) => `${value} ${value === 1 ? "visit" : "visits"}`)
  ];
}

async function loadActivity(): Promise<void> {
  const response = await browserApi.runtime.sendMessage({ type: "guardrail:get-activity" }) as RuntimeResponse<ActivityRow[]>;
  if (!response?.ok || !response.data) throw new Error(response?.error ?? "Could not read activity.");
  const rows = response.data;
  const current = rows.filter((row) => "start" in row);
  const legacy = rows.filter((row) => "hour" in row);
  charts.replaceChildren(...renderCharts(current, 15));
  if (legacy.length) {
    const details = document.createElement("details");
    const label = document.createElement("summary");
    label.textContent = "Earlier activity in hourly intervals";
    details.append(label, ...renderCharts(legacy, 60));
    charts.append(details);
  }
  charts.hidden = !rows.length;
  clearButton.disabled = !rows.length;
  status.textContent = rows.length ? "" : "No activity recorded yet.";
}

function report(error: unknown): void {
  status.textContent = error instanceof Error ? error.message : "Could not read activity.";
}

clearButton.addEventListener("click", () => {
  if (!window.confirm("Clear the recorded activity on this device?")) return;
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
  void loadActivity().catch(report);
} else {
  status.textContent = "Activity tracking is available in Chrome.";
}
