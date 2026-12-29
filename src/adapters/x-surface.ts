import { X_CARD_SELECTOR } from "./x-dom";

export const HOME_TAB_SELECTOR = "[role='tab'], [data-slot='xds-tab'], [data-slot='xds-tabs-trigger'], [data-pinned-timeline]";
export const COMPOSER_SELECTOR = "[data-testid='tweetTextarea_0'], [data-testid='tweetButtonInline'], [data-slot='composer'], textarea[aria-multiline='true']";
const SELECTED = "[aria-selected='true'], [aria-current='page'], [data-state='active']";
const EXCLUDED = "aside, [role='dialog'], [hidden], [aria-hidden='true'], [inert]";

export type SelectedHomeTimeline = "forYou" | "following" | null;

function normalizeTabText(value: string): string {
  return value.replace(/\s+/g, " ").trim().toLowerCase();
}

export function detectHomeTab(tab: Element): SelectedHomeTimeline {
  const pinned = tab.getAttribute("data-pinned-timeline");
  if (pinned === "for-you") return "forYou";
  if (pinned === "following") return "following";
  if (pinned) return null;
  const labels = [(tab as HTMLElement).innerText ?? tab.textContent ?? "", tab.getAttribute("aria-label") ?? ""].map(normalizeTabText);
  if (labels.some((label) => /^(for you|para ti|voor jou)$/.test(label))) return "forYou";
  if (labels.some((label) => /^(following|siguiendo|volgend)$/.test(label))) return "following";
  return null;
}

function visible(node: HTMLElement): boolean {
  return !node.closest(EXCLUDED) && node.getClientRects().length > 0 && getComputedStyle(node).visibility === "visible";
}

export function xPrimary(): HTMLElement | null {
  const active = (selector: string) => Array.from(document.querySelectorAll<HTMLElement>(selector)).filter(visible);
  const columns = active("[data-testid='primaryColumn']");
  const roots = columns.length ? columns : active("main, [role='main']");
  return roots.length === 1 ? roots[0] : null;
}

export function homeTabs(primary: ParentNode): HTMLElement[] {
  return Array.from(primary.querySelectorAll<HTMLElement>(HOME_TAB_SELECTOR))
    .filter((tab) => !tab.closest(X_CARD_SELECTOR) && visible(tab));
}

export function detectSelectedHomeTimeline(root: ParentNode | null = xPrimary()): SelectedHomeTimeline {
  if (!root) return null;
  const tabs = homeTabs(root);
  const selected = tabs.filter((tab) => tab.matches(SELECTED));
  if (selected.length !== 1) return null;
  const tab = selected[0];
  const kind = detectHomeTab(tab);
  if (!kind || tab.hasAttribute("data-pinned-timeline")) return kind;
  const group = tab.closest("[role='tablist']") ?? tab.parentElement;
  return group && tabs.some((other) => group.contains(other) && detectHomeTab(other) === (kind === "forYou" ? "following" : "forYou"))
    ? kind : null;
}

export function isXHomeSurfaceReady(): boolean {
  const primary = xPrimary();
  if (!primary || location.pathname !== "/home") return false;
  const tabs = homeTabs(primary);
  if (tabs.some((tab) => detectHomeTab(tab) === "forYou" || tab.dataset.pinnedTimeline === "following")) return true;
  const marker = Array.from(primary.querySelectorAll<HTMLElement>(
    COMPOSER_SELECTOR + ", [role='tablist'][aria-label*='Home' i], [aria-label^='Timeline: Home' i]"
  )).find((node) => !node.closest(X_CARD_SELECTOR) && visible(node));
  // A reply editor beneath the detail post can survive a route change to Home.
  const first = primary.querySelector(X_CARD_SELECTOR);
  return Boolean(marker && (!first || marker.contains(first) || (marker.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING)));
}
