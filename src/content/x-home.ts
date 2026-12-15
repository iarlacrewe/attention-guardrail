import { ownsKeys } from "./keyboard";

export const X_HOME_ATTR = "data-focusdeck-home";
const TABS_ATTR = "data-focusdeck-home-tabs";
const PRIMARY_ATTR = "data-focusdeck-home-primary";
const NAV_ATTR = "data-focusdeck-home-nav";
const HIDDEN_ATTR = "data-focusdeck-home-hidden";
const HOME_TAB_LABEL = /^(for you|following)$/i;
const HEADER_SELECTOR = "header[role='banner'], nav[aria-label='Primary' i]";
const GESTURE_GAP_MS = 220;
const GESTURE_THRESHOLD = 28;
const correctedTabs = new WeakSet<HTMLElement>();

export const X_HOME_STYLE = `
  html[${X_HOME_ATTR}] {
    --guardrail-post-width: min(40rem, calc(100vw - 2rem));
    --guardrail-home-line: color-mix(in srgb, CanvasText 15%, Canvas);
    --guardrail-home-panel: color-mix(in srgb, CanvasText 3%, Canvas);
    --guardrail-home-edge: 74px;
    overscroll-behavior: none;
    scrollbar-width: none;
  }
  html[${X_HOME_ATTR}] body {
    background: var(--guardrail-home-panel);
  }
  html[${X_HOME_ATTR}]:has([data-focusdeck-focused='true']) {
    overflow: hidden !important;
  }
  html[${X_HOME_ATTR}] main {
    display: block !important;
    width: 100% !important;
    max-width: none !important;
    margin-inline: auto !important;
    flex: 1 1 auto !important;
  }
  html[${X_HOME_ATTR}] [${PRIMARY_ATTR}] {
    width: var(--guardrail-post-width) !important;
    max-width: var(--guardrail-post-width) !important;
    margin-inline: auto !important;
    border-inline: none !important;
    padding-block: max(var(--guardrail-home-edge), calc(50dvh - 10rem)) 52dvh;
    flex: 0 1 auto !important;
  }
  html[${X_HOME_ATTR}] [${PRIMARY_ATTR}]:not(main) > :first-child:has([${TABS_ATTR}]) {
    width: 100%;
  }
  html[${X_HOME_ATTR}] main > :has([${PRIMARY_ATTR}]) {
    width: 100% !important;
    max-width: none !important;
    margin-inline: auto !important;
  }
  html[${X_HOME_ATTR}] [${HIDDEN_ATTR}],
  html[${X_HOME_ATTR}] :is([data-testid='sidebarColumn'], aside[aria-label='Timeline: Trending now']) {
    display: none !important;
  }
  html[${X_HOME_ATTR}] [${NAV_ATTR}] {
    position: fixed !important;
    top: 1rem;
    left: max(.75rem, calc((100vw - 69rem) / 2));
    width: auto !important;
    max-width: max-content !important;
    z-index: 5;
  }
  html[${X_HOME_ATTR}] [${TABS_ATTR}] {
    position: fixed !important;
    top: .75rem;
    left: 50%;
    width: min(22rem, 54vw) !important;
    min-height: 2.75rem;
    transform: translateX(-50%);
    border: 1px solid var(--guardrail-home-line);
    border-radius: 999px;
    background: Canvas;
    color: CanvasText;
    overflow: hidden;
    z-index: 4;
  }
  html[${X_HOME_ATTR}] [${TABS_ATTR}] [role='tab'] {
    min-height: 2.75rem;
  }
  html[${X_HOME_ATTR}] [data-focusdeck-focused='true'] {
    border: 1px solid var(--guardrail-home-line);
    border-radius: 1.25rem !important;
    box-shadow: 0 10px 36px color-mix(in srgb, CanvasText 9%, transparent) !important;
    scroll-margin-block: var(--guardrail-home-edge);
  }
  @media (max-width: 860px) {
    html[${X_HOME_ATTR}] [${NAV_ATTR}] {
      top: .75rem;
      left: .75rem;
      transform: scale(.78);
      transform-origin: top left;
    }
  }
`;

export function hasXHomeNavigationMutation(records: MutationRecord[]): boolean {
  return records.some((record) =>
    (record.target instanceof Element && Boolean(record.target.closest(HEADER_SELECTOR))) ||
    Array.from(record.addedNodes).some((node) => node instanceof Element &&
      (node.matches(HEADER_SELECTOR) || Boolean(node.querySelector(HEADER_SELECTOR)))));
}

export function applyXHomeLayout(enabled: boolean): void {
  const root = document.documentElement;
  if (!enabled) {
    if (!root.hasAttribute(X_HOME_ATTR)) return;
    root.removeAttribute(X_HOME_ATTR);
    for (const attr of [TABS_ATTR, PRIMARY_ATTR, NAV_ATTR, HIDDEN_ATTR]) {
      document.querySelectorAll(`[${attr}]`).forEach((el) => el.removeAttribute(attr));
    }
    return;
  }

  const main = document.querySelector("main");
  const primary = document.querySelector("[data-testid='primaryColumn']") ?? main;
  if (!primary) return;
  root.setAttribute(X_HOME_ATTR, "");
  primary.setAttribute(PRIMARY_ATTR, "");

  for (const tablist of (main ?? primary).querySelectorAll("[role='tablist']")) {
    const tabs = Array.from(tablist.querySelectorAll<HTMLElement>("[role='tab']"));
    const keep = (tab: HTMLElement) =>
      HOME_TAB_LABEL.test((tab.getAttribute("aria-label") || tab.textContent || "").trim());
    if (!tabs.some(keep)) continue;
    tablist.setAttribute(TABS_ATTR, "");
    for (const tab of tabs) {
      let slot = tab;
      while (slot.parentElement && slot.parentElement !== tablist &&
             slot.parentElement.querySelectorAll("[role='tab']").length === 1) {
        slot = slot.parentElement;
      }
      slot.toggleAttribute(HIDDEN_ATTR, !keep(tab));
    }
    const selected = tabs.find((tab) => tab.getAttribute("aria-selected") === "true");
    if (selected && !keep(selected) && !correctedTabs.has(selected)) {
      correctedTabs.add(selected);
      tabs.find(keep)?.click();
    }
  }

  const navigation = Array.from(document.querySelectorAll(HEADER_SELECTOR));
  for (const header of navigation.filter((node) => !node.parentElement?.closest(HEADER_SELECTOR))) {
    const controls = Array.from(header.querySelectorAll<HTMLElement>("a[href], button, [role='button']"));
    const keep = controls.filter((control) => {
      const href = control.getAttribute("href")?.split(/[?#]/)[0];
      const label = (control.getAttribute("aria-label") || control.textContent || "").trim();
      const id = control.getAttribute("data-testid") ?? "";
      return /^(AppTabBar_Profile_Link|SideNav_NewTweet_Button)$/.test(id) ||
        href === "/compose/post" || /^(profile|post)$/i.test(label);
    });
    // Keep native profile and composer handlers mounted.
    header.toggleAttribute(HIDDEN_ATTR, keep.length === 0);
    header.toggleAttribute(NAV_ATTR, keep.length > 0);
    for (const control of controls) {
      control.toggleAttribute(HIDDEN_ATTR, !keep.some((item) => item.contains(control) || control.contains(item)));
    }
  }
}

function scrollCard(card: HTMLElement, delta: number): void {
  let parent = card.parentElement;
  while (parent && parent !== document.body) {
    if (/auto|scroll/.test(window.getComputedStyle(parent).overflowY) && parent.scrollHeight > parent.clientHeight) {
      parent.scrollBy({ top: delta, behavior: "instant" });
      return;
    }
    parent = parent.parentElement;
  }
  window.scrollBy({ top: delta, behavior: "instant" });
}

export function centerXHomeCard(card: HTMLElement): void {
  const rect = card.getBoundingClientRect();
  const edge = Math.min(74, window.innerHeight / 5);
  const top = Math.max(edge, (window.innerHeight - rect.height) / 2);
  const delta = rect.top - top;
  if (Math.abs(delta) > 1) scrollCard(card, delta);
}

export function installXHomeWheel(
  isActive: () => boolean,
  currentCard: () => HTMLElement | null,
  move: (direction: 1 | -1) => void
): () => void {
  let lastWheel = -Infinity;
  let distance = 0;
  let gesture: "navigate" | "read" | null = null;
  const onWheel = (event: WheelEvent) => {
    if (!isActive()) return;
    const origin = event.composedPath()[0];
    if (!event.isTrusted || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey ||
        ownsKeys(origin) || (origin instanceof Element && origin.closest("[role='slider'], [contenteditable='true']"))) return;

    if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) {
      if (event.deltaX) event.preventDefault();
      return;
    }

    event.preventDefault();
    const now = performance.now();
    if (now - lastWheel > GESTURE_GAP_MS) {
      distance = 0;
      gesture = null;
    }
    lastWheel = now;
    if (gesture === "navigate") return;

    const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? window.innerHeight : 1);
    const card = currentCard();
    if (card) {
      const rect = card.getBoundingClientRect();
      const edge = Math.min(74, window.innerHeight / 5);
      const tall = rect.height > window.innerHeight - 2 * edge;
      const available = delta > 0 ? rect.bottom - (window.innerHeight - edge) : edge - rect.top;
      if (tall && available > 2) {
        gesture = "read";
        scrollCard(card, Math.sign(delta) * Math.min(Math.abs(delta), available));
        return;
      }
    }
    // The tail of a reading gesture should stop at the card edge.
    if (gesture === "read") return;
    if (Math.sign(distance) !== Math.sign(delta)) distance = 0;
    distance += delta;
    if (Math.abs(distance) >= GESTURE_THRESHOLD) {
      gesture = "navigate";
      move(distance > 0 ? 1 : -1);
    }
  };

  window.addEventListener("wheel", onWheel, { capture: true, passive: false });
  return () => window.removeEventListener("wheel", onWheel, true);
}
