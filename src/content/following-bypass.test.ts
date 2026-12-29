// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import {
  detectHomeTab,
  detectSelectedHomeTimeline,
  isFollowingBypassActive,
  shouldPauseFollowingBypass,
  shouldResumeFromFollowingBypass,
  shouldSuppressFollowingLimitUi
} from "@/content/following-bypass";
import type { SiteSettings } from "@/types/messages";

function buildRoot(selectedLabels: string[]): ParentNode {
  const root = document.createElement("div");
  for (const label of ["For you", "Following"]) {
    const tab = document.createElement("button");
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-selected", String(selectedLabels.includes(label)));
    tab.textContent = label;
    tab.getClientRects = () => [new DOMRect()] as unknown as DOMRectList;
    root.append(tab);
  }
  document.body.replaceChildren(root);
  return root;
}

const ENABLED_SETTINGS: SiteSettings = {
  enabled: true,
  suppressPromptDate: "",
  hideDistractingElements: false,
  bypassFollowingFeed: true
};

describe("Following bypass helpers", () => {
  it.each([["for-you", "Para tiPara ti", "forYou"], ["following", "SiguiendoSiguiendo", "following"],
    ["for-you", "おすすめおすすめ", "forYou"]])("recognizes pinned %s tabs despite decorative label copies", (pinned, label, selected) => {
    const tab = { textContent: label, getAttribute: (name: string) => name === "data-pinned-timeline" ? pinned : null } as unknown as Element;
    expect(detectHomeTab(tab)).toBe(selected);
  });

  it.each([["Voor jou", "forYou"], ["Volgend", "following"]])("recognizes the Dutch %s tab", (label, selected) => {
    const tab = { textContent: label, getAttribute: () => null } as unknown as Element;
    expect(detectHomeTab(tab)).toBe(selected);
  });

  it("detects the selected Following tab", () => {
    const root = buildRoot(["Following"]);

    expect(detectSelectedHomeTimeline(root)).toBe("following");
    expect(isFollowingBypassActive(ENABLED_SETTINGS, true, root)).toBe(true);
  });

  it("ignores hidden matches and requires positive selection in the Home switcher", () => {
    const root = buildRoot(["Following"]);
    const selected = root.querySelector<HTMLElement>("[aria-selected=true]")!;
    selected.hidden = true;
    expect(isFollowingBypassActive(ENABLED_SETTINGS, true, root)).toBe(false);
    selected.hidden = false;
    root.querySelector("[aria-selected=false]")!.remove();
    expect(isFollowingBypassActive(ENABLED_SETTINGS, true, root)).toBe(false);
  });

  it("does not activate when For you is selected", () => {
    const root = buildRoot(["For you"]);

    expect(detectSelectedHomeTimeline(root)).toBe("forYou");
    expect(isFollowingBypassActive(ENABLED_SETTINGS, true, root)).toBe(false);
  });

  it("fails safe when the selected tab is ambiguous", () => {
    const root = buildRoot(["For you", "Following"]);

    expect(detectSelectedHomeTimeline(root)).toBeNull();
    expect(isFollowingBypassActive(ENABLED_SETTINGS, true, root)).toBe(false);
  });

  it("pauses active sessions and resumes paused bypass sessions", () => {
    expect(shouldPauseFollowingBypass("active")).toBe(true);
    expect(shouldPauseFollowingBypass("paused")).toBe(false);
    expect(shouldResumeFromFollowingBypass("paused", "followingBypass")).toBe(true);
    expect(shouldResumeFromFollowingBypass("paused", "details")).toBe(false);
  });

  it("suppresses daily-limit UI while the bypass is active", () => {
    expect(shouldSuppressFollowingLimitUi(true)).toBe(true);
    expect(shouldSuppressFollowingLimitUi(false)).toBe(false);
  });
});
