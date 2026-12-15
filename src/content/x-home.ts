import { detectHomeTab } from "./following-bypass";
import { X_CARD_SELECTOR } from "@/adapters/x-dom";

import type { PostDecision } from "@/types/adapter";

export const X_HOME_ATTR = "data-focusdeck-home";
const TABS_ATTR = "data-focusdeck-home-tabs";
const PRIMARY_ATTR = "data-focusdeck-home-primary";
const NAV_ATTR = "data-focusdeck-home-nav";
const HIDDEN_ATTR = "data-focusdeck-home-hidden";
const ACTIONS_ATTR = "data-focusdeck-home-actions";
const ACTIVE_ATTR = "data-focusdeck-home-active";
const ROW_ATTR = "data-focusdeck-home-row";
const COMPOSER_SELECTOR = "[data-testid='tweetTextarea_0'], [data-testid='tweetButtonInline']";
const OFFSET_PROPERTY = "--guardrail-post-offset";
const ROW_OFFSET_PROPERTY = "--guardrail-row-offset";
const HEIGHT_PROPERTY = "--guardrail-post-height";
const POST_GAP = 8;
const NATIVE_ACTION_SELECTOR = "[role='group']:has([data-testid='like'], [data-testid='unlike'], [data-testid='reply'], [data-testid='retweet'], [data-engagement-action])";
let homeActions: HTMLElement | null = null;
let homeCard: HTMLElement | null = null;
let homeRow: HTMLElement | null = null;
let homeChrome: HTMLElement[] = [];
let homeResizeObserver: ResizeObserver | null = null;
const HEADER_SELECTOR = "header[role='banner'], nav[aria-label='Primary' i], nav[aria-label='Principal' i]";
const correctedTabs = new WeakSet<HTMLElement>();

export const X_HOME_STYLE = `
  html[${X_HOME_ATTR}] {
    --guardrail-post-width: min(40rem, calc(100vw - 2rem));
    --guardrail-home-line: color-mix(in srgb, CanvasText 15%, Canvas);
    --guardrail-home-panel: color-mix(in srgb, CanvasText 3%, Canvas);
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
    padding-block: 0 !important;
    justify-content: flex-start !important;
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
  html[${X_HOME_ATTR}] :is([data-testid*='grok' i][data-testid*='drawer' i], [data-testid*='chat' i][data-testid*='drawer' i],
     [data-testid*='message' i][data-testid*='drawer' i], [data-testid*='dmDrawer' i],
     [aria-label='Grok' i], [aria-label='Chat' i], [aria-label='Messages' i],
     [aria-label='Mensajes' i], a[href='/grok'], a[href='/messages']):not([${PRIMARY_ATTR}] *, [role='menu'] *) {
    display: none !important;
  }
  html[${X_HOME_ATTR}] [data-focusdeck-focused='true'] {
    border: 1px solid var(--guardrail-home-line);
    border-radius: 1.25rem 1.25rem 0 0 !important;
    min-height: 0 !important;
    box-sizing: border-box;
    max-height: var(${HEIGHT_PROPERTY}, calc(100dvh - var(--guardrail-home-footer) - 1rem)) !important;
    translate: 0 var(${OFFSET_PROPERTY}, 0px);
    z-index: 1;
    overflow-y: auto !important;
    overscroll-behavior: contain;
    box-shadow: 0 10px 36px color-mix(in srgb, CanvasText 9%, transparent) !important;
  }
  html[${X_HOME_ATTR}] [${ROW_ATTR}] {
    translate: 0 var(${ROW_OFFSET_PROPERTY}, 0px);
    z-index: 1;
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
    position: relative;
    z-index: 1;
    translate: 0 var(${OFFSET_PROPERTY}, 0px);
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
  @media (max-width: 860px) {
    html[${X_HOME_ATTR}] [${NAV_ATTR}] {
      position: relative !important;
      top: auto;
      left: auto;
      margin-inline: auto;
      max-width: var(--guardrail-post-width) !important;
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

  for (const tablist of primary.querySelectorAll("[role='tablist']")) {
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
    let strip: Element = tablist;
    const excluded = `article, [data-testid='cellInnerDiv'], ${COMPOSER_SELECTOR}`;
    while (strip.parentElement && strip.parentElement !== primary && !strip.parentElement.querySelector(excluded)) {
      strip = strip.parentElement;
    }
    const controls = strip.querySelectorAll("button, a[href], [role='button']");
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
    const keep = controls.filter((control) => {
      const label = (control.getAttribute("aria-label") || control.textContent || "").trim();
      const id = control.getAttribute("data-testid") ?? "";
      return id === "AppTabBar_Profile_Link" || /^(profile|perfil)$/i.test(label);
    });
    // Only the profile belongs in the sidebar. The inline composer remains in the primary column.
    header.toggleAttribute(HIDDEN_ATTR, keep.length === 0);
    header.toggleAttribute(NAV_ATTR, keep.length > 0);
    for (const control of controls) {
      control.toggleAttribute(HIDDEN_ATTR, !keep.some((item) => item.contains(control) || control.contains(item)));
    }
  }
}

function resetHomeScroll(primary: HTMLElement): void {
  for (let parent: HTMLElement | null = primary; parent; parent = parent.parentElement) {
    if (parent.scrollTop) parent.scrollTop = 0;
  }
  if (document.scrollingElement?.scrollTop) document.scrollingElement.scrollTop = 0;
}

function placeAtTop(): void {
  const primary = document.querySelector<HTMLElement>(`[${PRIMARY_ATTR}]`);
  if (!primary || !homeActions?.isConnected) return;
  resetHomeScroll(primary);
  const top = homeChrome.reduce((bottom, element) =>
    element.isConnected ? Math.max(bottom, element.getBoundingClientRect().bottom) : bottom,
    Math.max(0, primary.getBoundingClientRect().top));

  // Keep native posts in their virtualized rows so X retains its handlers and feed identities.
  // Offset only the presented row and its footer to the space below X's own header and composer.
  const footer = homeActions;
  const align = (element: HTMLElement, y: number, property = OFFSET_PROPERTY) => {
    const currentOffset = parseFloat(element.style.getPropertyValue(property)) || 0;
    const naturalTop = element.getBoundingClientRect().top - currentOffset;
    const offset = Math.round(y - naturalTop);
    if (offset !== currentOffset) element.style.setProperty(property, `${offset}px`);
  };
  if (!homeCard?.isConnected) {
    align(footer, top + POST_GAP);
    return;
  }

  const cardTop = top + POST_GAP;
  const available = `${Math.max(1, Math.floor(window.innerHeight - cardTop - footer.offsetHeight - POST_GAP))}px`;
  if (homeCard.style.getPropertyValue(HEIGHT_PROPERTY) !== available) {
    homeCard.style.setProperty(HEIGHT_PROPERTY, available);
  }
  const row = homeRow ?? homeCard;
  align(row, cardTop + row.getBoundingClientRect().top - homeCard.getBoundingClientRect().top,
    homeRow ? ROW_OFFSET_PROPERTY : OFFSET_PROPERTY);
  align(footer, homeCard.getBoundingClientRect().bottom);
}

function clearPreviousCardStyle(): void {
  if (!homeCard) return;
  homeCard.style.removeProperty(OFFSET_PROPERTY);
  homeCard.style.removeProperty(HEIGHT_PROPERTY);
  homeRow?.style.removeProperty(ROW_OFFSET_PROPERTY);
  homeRow?.removeAttribute(ROW_ATTR);
}

function getNativeRow(card: HTMLElement | null): HTMLElement | null {
  const row = card?.closest<HTMLElement>("[data-testid='cellInnerDiv']");
  if (!row || row === card) return null;
  const posts = Array.from(row.querySelectorAll(X_CARD_SELECTOR));
  return posts.every((post) => card?.contains(post)) ? row : null;
}

function getHomeChrome(primary: HTMLElement | null): HTMLElement[] {
  if (!primary) return [];
  const tabs = Array.from(primary.querySelectorAll<HTMLElement>(`[${TABS_ATTR}]`));
  const controls = Array.from(primary.querySelectorAll<HTMLElement>(COMPOSER_SELECTOR));
  if (controls.length < 2) return [...tabs, ...controls];

  // Measure the composer wrapper so its padding and any attachment preview count toward the layout.
  for (let node = controls[0].parentElement; node && node !== primary; node = node.parentElement) {
    if (node.querySelector(`[${TABS_ATTR}], ${X_CARD_SELECTOR}`)) break;
    if (controls.every((control) => node.contains(control))) return [...tabs, node];
  }
  return [...tabs, ...controls];
}

export function clearXHomeActions(): void {
  if (!homeActions) return;
  clearPreviousCardStyle();
  homeCard = null;
  homeRow = null;
  homeActions?.remove();
  homeActions = null;
  homeResizeObserver?.disconnect();
  homeResizeObserver = null;
  homeChrome = [];
  window.removeEventListener("resize", placeAtTop);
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
  const primary = document.querySelector<HTMLElement>(`[${PRIMARY_ATTR}]`);
  const chrome = getHomeChrome(primary);
  const row = getNativeRow(card);
  const changed = homeCard !== card || homeRow !== row || chrome.length !== homeChrome.length ||
    chrome.some((element, index) => element !== homeChrome[index]);
  if (homeCard !== card || homeRow !== row) clearPreviousCardStyle();
  homeCard = card;
  homeRow = row;
  homeRow?.setAttribute(ROW_ATTR, "");
  homeChrome = chrome;

  const focused = homeActions.contains(document.activeElement) ? document.activeElement as HTMLElement : null;
  if (card && card.nextElementSibling !== homeActions) {
    card.after(homeActions);
  } else if (!card && primary && homeActions.parentElement !== primary) {
    primary.append(homeActions);
  }

  if (changed) {
    if (typeof ResizeObserver !== "undefined") {
      homeResizeObserver ??= new ResizeObserver(placeAtTop);
      homeResizeObserver.disconnect();
      for (const element of [...homeChrome, homeActions, ...(card ? [card] : [])]) {
        homeResizeObserver.observe(element);
      }
    }
    window.addEventListener("resize", placeAtTop);
  }
  placeAtTop();
  focused?.focus({ preventScroll: true });
}
