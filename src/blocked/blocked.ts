import { browserApi } from "@/shared/browser-polyfill";
import { normalizeDomain } from "@/shared/domains";

const supplied = new URLSearchParams(location.search).get("domain");
const domain = normalizeDomain(supplied ?? "");
if (domain && domain === supplied) {
  document.getElementById("blockTitle")!.textContent = `${domain} is blocked`;
  const [navigation] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
  if (window.top === window && navigation?.type === "navigate") {
    void browserApi.runtime.sendMessage({ type: "guardrail:record-block" }).catch(() => undefined);
  }
}
document.getElementById("openSettings")!.addEventListener("click", () => {
  void browserApi.runtime.openOptionsPage();
});
