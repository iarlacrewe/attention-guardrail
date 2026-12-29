import type { SiteSettings } from "@/types/messages";
import type { PauseReason, SessionPhase } from "@/types/session";

import { detectSelectedHomeTimeline } from "@/adapters/x-surface";
export { detectHomeTab, detectSelectedHomeTimeline } from "@/adapters/x-surface";

export function isFollowingBypassActive(
  settings: SiteSettings | null | undefined,
  isFeedRouteActive: boolean,
  root?: ParentNode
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
