import type { SiteSettings } from "@/types/messages";
import type { PauseReason, SessionPhase } from "@/types/session";

export type SelectedHomeTimeline = "forYou" | "following" | null;

function normalizeTabText(value: string): string {
  return value.replace(/\s+/g, " ").trim().toLowerCase();
}

export function detectHomeTab(tab: Element): SelectedHomeTimeline {
  const pinned = tab.getAttribute("data-pinned-timeline");
  if (pinned === "for-you") return "forYou";
  if (pinned === "following") return "following";
  const labels = [tab.textContent ?? "", tab.getAttribute("aria-label") ?? ""].map(normalizeTabText);
  if (labels.some((label) => /^(for you|para ti|voor jou)$/.test(label))) return "forYou";
  if (labels.some((label) => /^(following|siguiendo|volgend)$/.test(label))) return "following";
  return null;
}

export function detectSelectedHomeTimeline(root: ParentNode = document): SelectedHomeTimeline {
  const selectedTabs = Array.from(root.querySelectorAll("[role='tab'][aria-selected='true']"));
  const matches = new Set(selectedTabs.map(detectHomeTab).filter((tab) => tab !== null));
  return matches.size === 1 ? matches.values().next().value ?? null : null;
}

export function isFollowingBypassActive(
  settings: SiteSettings | null | undefined,
  isFeedRouteActive: boolean,
  root: ParentNode = document
): boolean {
  return Boolean(settings?.bypassFollowingFeed) && isFeedRouteActive && detectSelectedHomeTimeline(root) === "following";
}

export function shouldPauseFollowingBypass(phase: SessionPhase): boolean {
  return phase === "active";
}

export function shouldResumeFromFollowingBypass(phase: SessionPhase, pauseReason: PauseReason): boolean {
  return phase === "paused" && pauseReason === "followingBypass";
}

export function shouldSuppressFollowingLimitUi(bypassActive: boolean): boolean {
  return bypassActive;
}
