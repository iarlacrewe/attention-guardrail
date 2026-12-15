import { detectHomeTab } from "./following-bypass";

import type { PostDecision } from "@/types/adapter";

export const X_HOME_ATTR = "data-focusdeck-home";
const TABS_ATTR = "data-focusdeck-home-tabs";
const PRIMARY_ATTR = "data-focusdeck-home-primary";
const NAV_ATTR = "data-focusdeck-home-nav";
const HIDDEN_ATTR = "data-focusdeck-home-hidden";
const POST_ATTR = "data-focusdeck-home-compose";
const ACTIONS_ATTR = "data-focusdeck-home-actions";
const ACTIVE_ATTR = "data-focusdeck-home-active";
const NATIVE_ACTION_SELECTOR = "[role='group']:has([data-testid='like'], [data-testid='unlike'], [data-testid='reply'], [data-testid='retweet'], [data-engagement-action])";
let homeActions: HTMLElement | null = null;
const HEADER_SELECTOR = "header[role='banner'], nav[aria-label='Primary' i], nav[aria-label='Principal' i]";
const correctedTabs = new WeakSet<HTMLElement>();

export const X_HOME_STYLE = `
  html[${X_HOME_ATTR}] {
    --guardrail-post-width: min(40rem, calc(100vw - 2rem));
    --guardrail-home-line: color-mix(in srgb, CanvasText 15%, Canvas);
    --guardrail-home-panel: color-mix(in srgb, CanvasText 3%, Canvas);
    --guardrail-home-edge: 74px;
    --guardrail-home-footer: 56px;
    overscroll-behavior: none;
    scrollbar-width: none;
  }
  html[${X_HOME_ATTR}] body {
    background: var(--guardrail-home-panel);
  }
  html[${X_HOME_ATTR}][${ACTIVE_ATTR}],
  html[${X_HOME_ATTR}][${ACTIVE_ATTR}] body {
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
    max-width: min(9rem, calc((100vw - var(--guardrail-post-width)) / 2 - 1.5rem)) !important;
    z-index: 5;
  }
  html[${X_HOME_ATTR}] [${POST_ATTR}] {
    display: inline-flex !important;
    align-items: center;
    width: max-content !important;
    min-width: 0 !important;
    max-width: 100% !important;
    min-height: 0 !important;
    height: auto !important;
    margin: .25rem 0;
    padding: .45rem .8rem !important;
    border: 1px solid var(--guardrail-home-line) !important;
    border-radius: 999px;
    color: CanvasText !important;
    background: Canvas !important;
    box-shadow: none !important;
    font: 600 .875rem/1.25 system-ui, sans-serif;
  }
  html[${X_HOME_ATTR}] [${POST_ATTR}] > * { display: none !important; }
  html[${X_HOME_ATTR}] [${POST_ATTR}]::after { content: "Post"; }
  html[${X_HOME_ATTR}] :is([data-testid*='grok' i][data-testid*='drawer' i], [data-testid*='chat' i][data-testid*='drawer' i],
     [data-testid*='message' i][data-testid*='drawer' i], [data-testid*='dmDrawer' i],
     [aria-label='Grok' i], [aria-label='Chat' i], [aria-label='Messages' i],
     [aria-label='Mensajes' i], a[href='/grok'], a[href='/messages']):not([${PRIMARY_ATTR}] *, [role='menu'] *) {
    display: none !important;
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
    border-radius: 1.25rem 1.25rem 0 0 !important;
    min-height: 0 !important;
    max-height: max(8rem, calc(100dvh - var(--guardrail-home-edge) - var(--guardrail-home-footer) - 1rem));
    overflow-y: auto !important;
    overscroll-behavior: contain;
    box-shadow: 0 10px 36px color-mix(in srgb, CanvasText 9%, transparent) !important;
    scroll-margin-block: var(--guardrail-home-edge);
  }
  html[${X_HOME_ATTR}] [data-focusdeck-focused='true'] ${NATIVE_ACTION_SELECTOR} {
    display: none !important;
  }
  html[${X_HOME_ATTR}] [${ACTIONS_ATTR}] {
    box-sizing: border-box;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: .35rem;
    min-height: var(--guardrail-home-footer);
    margin: 0 !important;
    padding: .4rem .6rem;
    border: 1px solid var(--guardrail-home-line);
    border-top: 0;
    border-radius: 0 0 1.25rem 1.25rem;
    background: Canvas;
    color: CanvasText;
    scroll-margin-top: var(--guardrail-home-edge);
  }
  html[${X_HOME_ATTR}] [${ACTIONS_ATTR}] button {
    min-height: 2.5rem;
    border: 1px solid transparent;
    border-radius: .6rem;
    background: transparent;
    color: inherit;
    font: 600 .825rem/1.25 system-ui, sans-serif;
    cursor: pointer;
  }
  html[${X_HOME_ATTR}] [${ACTIONS_ATTR}] button:hover,
  html[${X_HOME_ATTR}] [${ACTIONS_ATTR}] button[data-next] {
    background: var(--guardrail-home-panel);
    border-color: var(--guardrail-home-line);
  }
  html[${X_HOME_ATTR}] [${ACTIONS_ATTR}] button[hidden] { display: none; }
  html[${X_HOME_ATTR}] [${ACTIONS_ATTR}]:has(button[hidden]) button[data-next] { grid-column: 1 / -1; }
  @media (max-width: 960px) {
    html[${X_HOME_ATTR}] { --guardrail-home-edge: 110px; }
    html[${X_HOME_ATTR}] [${NAV_ATTR}] {
      top: 3.65rem;
      left: 50%;
      max-width: calc(100vw - 2rem) !important;
      transform: translateX(-50%);
    }
    html[${X_HOME_ATTR}] [${NAV_ATTR}] nav {
      display: flex !important;
      flex-direction: row !important;
      align-items: center;
      gap: .5rem;
    }
  }
`;

export function hasXHomeNavigationMutation(records: MutationRecord[]): boolean {
  const navSelector = `${HEADER_SELECTOR}, [${TABS_ATTR}]`;
  return records.some((record) =>
    (record.target instanceof Element &&
      Boolean(record.target.closest(navSelector) || record.target.querySelector(`:scope > [${TABS_ATTR}]`))) ||
    Array.from(record.addedNodes).some((node) => node instanceof Element &&
      (node.matches(navSelector) || Boolean(node.querySelector(navSelector)))));
}

export function applyXHomeLayout(enabled: boolean): void {
  const root = document.documentElement;
  if (!enabled) {
    if (!root.hasAttribute(X_HOME_ATTR)) return;
    root.removeAttribute(X_HOME_ATTR);
    clearXHomeActions();
    for (const attr of [TABS_ATTR, PRIMARY_ATTR, NAV_ATTR, HIDDEN_ATTR, POST_ATTR]) {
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
    const keep = (tab: HTMLElement) => detectHomeTab(tab) !== null;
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
    const strip = tablist.parentElement;
    const controls = strip && strip !== primary && !strip.querySelector("article, [data-testid='cellInnerDiv']")
      ? strip.querySelectorAll("button, a[href], [role='button']")
      : tablist.querySelectorAll("button, a[href], [role='button']");
    for (const control of controls) {
      if (!tabs.some((tab) => tab.contains(control) || control.contains(tab))) {
        control.setAttribute(HIDDEN_ATTR, "");
      }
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
    const isPost = (control: HTMLElement) => control.getAttribute("data-testid") === "SideNav_NewTweet_Button" ||
      control.getAttribute("href")?.split(/[?#]/)[0] === "/compose/post";
    const keep = controls.filter((control) => {
      const label = (control.getAttribute("aria-label") || control.textContent || "").trim();
      const id = control.getAttribute("data-testid") ?? "";
      return id === "AppTabBar_Profile_Link" || isPost(control) || /^(profile|perfil)$/i.test(label);
    });
    // Keep native profile and composer handlers mounted.
    header.toggleAttribute(HIDDEN_ATTR, keep.length === 0);
    header.toggleAttribute(NAV_ATTR, keep.length > 0);
    for (const control of controls) {
      control.toggleAttribute(HIDDEN_ATTR, !keep.some((item) => item.contains(control) || control.contains(item)));
      control.toggleAttribute(POST_ATTR, isPost(control));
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

export function clearXHomeActions(): void {
  homeActions?.remove();
  homeActions = null;
  document.documentElement.removeAttribute(ACTIVE_ATTR);
}

export function syncXHomeActions(
  card: HTMLElement | null,
  onDecision: (decision: PostDecision) => void,
  onNext: () => void
): void {
  if (!homeActions && !card) return;

  if (!homeActions) {
    homeActions = document.createElement("div");
    homeActions.setAttribute(ACTIONS_ATTR, "");
    homeActions.setAttribute("role", "group");
    homeActions.setAttribute("aria-label", "Post actions");
    const actions = [
      { label: "Like", run: () => onDecision("like") },
      { label: "Not interested", run: () => onDecision("notInterested") },
      { label: "Next", run: onNext }
    ];
    for (const { label, run } of actions) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = label;
      if (label === "Next") button.setAttribute("data-next", "");
      button.addEventListener("click", (event) => {
        event.stopPropagation();
        if (event.isTrusted) run();
      });
      homeActions.append(button);
    }
  }
  document.documentElement.setAttribute(ACTIVE_ATTR, "");
  homeActions.querySelectorAll<HTMLButtonElement>("button:not([data-next])").forEach((button) => {
    button.hidden = !card;
  });
  if (card && card.nextElementSibling !== homeActions) {
    const focused = homeActions.contains(document.activeElement) ? document.activeElement as HTMLElement : null;
    card.after(homeActions);
    const rect = card.getBoundingClientRect();
    const edge = document.documentElement.clientWidth <= 960 ? 110 : 74;
    const top = Math.max(edge, (window.innerHeight - rect.height - homeActions.offsetHeight) / 2);
    if (Math.abs(rect.top - top) > 1) scrollCard(card, rect.top - top);
    focused?.focus({ preventScroll: true });
  } else if (!card) {
    const primary = document.querySelector(`[${PRIMARY_ATTR}]`);
    if (primary && homeActions.parentElement !== primary) {
      primary.prepend(homeActions);
      homeActions.scrollIntoView?.({ block: "center", behavior: "instant" });
    }
  }
}
