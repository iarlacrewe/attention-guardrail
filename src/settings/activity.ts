import { activityByTimeOfDay, activityCsv, localHour, type ActivityRow } from "@/shared/activity";
import { browserApi } from "@/shared/browser-polyfill";
import type { RuntimeResponse } from "@/types/messages";

const body = document.querySelector<HTMLTableSectionElement>("#activityRows")!;
const progress = document.querySelector<HTMLParagraphElement>("#activityStatus")!;
const exportButton = document.querySelector<HTMLButtonElement>("#exportActivity")!;
const clearButton = document.querySelector<HTMLButtonElement>("#clearActivity")!;
const charts = document.querySelector<HTMLDivElement>("#activityCharts")!;
const activeChart = document.querySelector<HTMLElement>("#activeTimeChart")!;
const blockedChart = document.querySelector<HTMLElement>("#blockedVisitsChart")!;
let allRows: ActivityRow[] = [];

function formatDuration(milliseconds: number): string {
  const seconds = Math.floor(milliseconds / 1000);
  if (milliseconds > 0 && seconds === 0) return "<1s";
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  return hours ? `${hours}h ${minutes}m` : `${minutes}m ${seconds % 60}s`;
}

function renderChart(figure: HTMLElement, values: number[], format: (value: number) => string): void {
  figure.querySelector(".activity-chart")?.remove();
  const maximum = Math.max(...values);
  figure.querySelector<HTMLElement>(".activity-chart-empty")!.hidden = maximum > 0;
  if (!maximum) return;

  const chart = document.createElement("div");
  chart.className = "activity-chart";
  chart.setAttribute("role", "img");
  const scale = document.createElement("span");
  scale.className = "activity-chart-scale";
  scale.textContent = `Scale 0 to ${format(maximum)}`;
  const bars = document.createElement("div");
  bars.className = "activity-chart-bars";
  const hours = document.createElement("div");
  hours.className = "activity-chart-hours";
  const labels = values.map((value, hour) => {
    const time = `${String(hour).padStart(2, "0")}:00`;
    const label = `${time} · ${format(value)}`;
    const column = document.createElement("div");
    column.className = "activity-chart-bar";
    column.title = label;
    const bar = document.createElement("span");
    bar.style.height = `${value / maximum * 100}%`;
    column.append(bar);
    bars.append(column);
    if (hour % 4 === 0) {
      const tick = document.createElement("span");
      tick.textContent = time;
      hours.append(tick);
    }
    return label;
  });
  chart.setAttribute("aria-label", labels.join(", "));
  chart.append(scale, bars, hours);
  figure.append(chart);
}

async function loadRows(): Promise<void> {
  const response = await browserApi.runtime.sendMessage({ type: "guardrail:get-activity" }) as RuntimeResponse<ActivityRow[]>;
  if (!response?.ok || !response.data) throw new Error(response?.error ?? "Could not read activity.");
  allRows = response.data;
  const rows = allRows.slice(0, 30).map((entry) => {
    const row = document.createElement("tr");
    const seconds = Math.floor(entry.activeMs / 1000);
    for (const value of [
      localHour(entry).slice(0, 16).replace("T", " "),
      entry.domain,
      String(entry.blockedAttempts),
      `${Math.floor(seconds / 60)}m ${seconds % 60}s`
    ]) {
      const cell = document.createElement("td");
      cell.textContent = value;
      row.append(cell);
    }
    return row;
  });
  body.replaceChildren(...rows);
  const empty = !allRows.length;
  charts.hidden = empty;
  const totals = activityByTimeOfDay(allRows);
  renderChart(activeChart, totals.map((hour) => hour.activeMs), formatDuration);
  renderChart(blockedChart, totals.map((hour) => hour.blockedAttempts), (value) =>
    `${value} ${value === 1 ? "visit" : "visits"}`);
  exportButton.disabled = empty;
  clearButton.disabled = empty;
  progress.textContent = empty ? "No activity recorded yet." : `Showing ${rows.length} of ${allRows.length} hourly rows.`;
}

function report(error: unknown): void {
  progress.textContent = error instanceof Error ? error.message : "Could not read activity.";
}

exportButton.addEventListener("click", () => {
  const url = URL.createObjectURL(new Blob([activityCsv(allRows)], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "attention-guardrail-activity.csv";
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
});

clearButton.addEventListener("click", () => {
  if (!window.confirm("Clear the recorded activity on this device?")) return;
  clearButton.disabled = true;
  const clear = async () => {
    const response = await browserApi.runtime.sendMessage({ type: "guardrail:clear-activity" }) as RuntimeResponse;
    if (!response?.ok) throw new Error(response?.error ?? "Could not clear activity.");
    await loadRows();
    progress.textContent = "Activity history cleared.";
  };
  void clear().catch((error: unknown) => {
    clearButton.disabled = false;
    report(error);
  });
});

if (browserApi.idle && browserApi.alarms) {
  void loadRows().catch(report);
} else {
  progress.textContent = "Activity tracking is available in Chrome.";
}
