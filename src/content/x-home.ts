import { detectHomeTab } from "./following-bypass";
import { X_CARD_SELECTOR } from "@/adapters/x-dom";
import { setXUsagePanel, X_USAGE_STYLE } from "./x-usage";

import type { PostDecision } from "@/types/adapter";

export const X_HOME_ATTR = "data-focusdeck-home";
export const X_LAYOUT_ATTR = "data-guardrail-x-layout";
const TABS_ATTR = "data-focusdeck-home-tabs";
const PRIMARY_ATTR = "data-focusdeck-home-primary";
const NAV_ATTR = "data-focusdeck-home-nav";
const HIDDEN_ATTR = "data-focusdeck-home-hidden";
const HOME_HIDDEN_ATTR = "data-guardrail-home-hidden";
const ACTIONS_ATTR = "data-focusdeck-home-actions";
const ACTIVE_ATTR = "data-focusdeck-home-active";
const ROW_ATTR = "data-focusdeck-home-row";
const COMPOSER_SELECTOR = "[data-testid='tweetTextarea_0'], [data-testid='tweetButtonInline']";
const SETTINGS_ATTR = "data-guardrail-x-settings";
const SEARCH_ATTR = "data-guardrail-x-search";
const NAV_CONTROL = `:is([${SETTINGS_ATTR}], [${SEARCH_ATTR}] > button)`;
const NEW_POSTS_SELECTOR = "[data-testid='pillButton'], [data-testid='newPostsPill'], [data-testid='showMorePosts']";
const NEW_POSTS_LABEL = /^(?:(?:show|view)\s+(?:[\d,.]+\s+)?(?:(?:new|more)\s+)?posts|mostrar\s+(?:[\d.,]+\s+)?(?:posts|publicaciones|nuevos posts))\b/i;
const OFFSET_PROPERTY = "--guardrail-post-offset";
const ROW_OFFSET_PROPERTY = "--guardrail-row-offset";
const HEIGHT_PROPERTY = "--guardrail-post-height";
const POST_GAP = 8;
const NATIVE_ACTION_SELECTOR = "[role='group']:has([data-testid='like'], [data-testid='unlike'], [data-testid='reply'], [data-testid='retweet'], [data-engagement-action])";
const NATIVE_CONTROLS = {
  repost: "[data-testid='retweet'], [data-testid='unretweet'], [data-engagement-action='retweet'] button",
  like: "[data-testid='like'], [data-testid='unlike'], [data-engagement-action='like'] button",
  views: "a[href$='/analytics']"
};
const ICONS = {
  repost: "M3 8l4-4 4 4M7 4v12a2 2 0 0 0 2 2h3m9-2-4 4-4-4m4 4V8a2 2 0 0 0-2-2h-3",
  like: "M12 20l-1-.8C5.7 15 3 12.4 3 8.8A4.8 4.8 0 0 1 12 6a4.8 4.8 0 0 1 9 2.8c0 3.6-2.7 6.2-8 10.4z",
  views: "M5 19v-5m5 5V9m5 10V5m5 14V8",
  feedback: "M12 10v5m0 2.5v.1M4 18V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z",
  next: "M4 12h15m-6-6 6 6-6 6",
  search: "M16 10a6 6 0 1 1-12 0 6 6 0 0 1 12 0zm-1.5 4.5L21 21",
  settings: "M4 6h16M4 12h16M4 18h16M8 3v6m8 0v6m-6 0v6"
};
type ActionIcon = keyof typeof ICONS;

function makeIcon(icon: ActionIcon): SVGSVGElement {
  const namespace = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(namespace, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", "19");
  svg.setAttribute("height", "19");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(namespace, "path");
  path.setAttribute("d", ICONS[icon]);
  path.setAttribute("fill", "none");
  path.setAttribute("stroke", "currentColor");
  path.setAttribute("stroke-width", "1.7");
  path.setAttribute("stroke-linecap", "round");
  path.setAttribute("stroke-linejoin", "round");
  svg.append(path);
  return svg;
}

function createSearch(): HTMLElement {
  const search = document.createElement("div");
  search.setAttribute(SEARCH_ATTR, "");
  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.title = "Search";
  toggle.setAttribute("aria-label", "Search");
  toggle.setAttribute("aria-expanded", "false");
  const label = document.createElement("span");
  label.textContent = "Search";
  toggle.append(makeIcon("search"), label);

  const form = document.createElement("form");
  form.hidden = true;
  form.setAttribute("role", "search");
  form.setAttribute("aria-label", "Search X");
  form.action = "/search";
  const input = document.createElement("input");
  input.type = "search";
  input.name = "q";
  input.placeholder = "Search X";
  input.setAttribute("aria-label", "Search X");
  input.autocomplete = "off";
  input.required = true;
  form.append(input);
  toggle.addEventListener("click", () => {
    form.hidden = !form.hidden;
    toggle.setAttribute("aria-expanded", String(!form.hidden));
    if (!form.hidden) input.focus();
  });
  form.addEventListener("submit", (event) => {
    input.value = input.value.trim();
    if (input.value) return;
    event.preventDefault();
    input.reportValidity();
  });
  form.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    form.hidden = true;
    toggle.setAttribute("aria-expanded", "false");
    toggle.focus();
  });
  search.append(toggle, form);
  return search;
}
let homeActions: HTMLElement | null = null;
let homeCard: HTMLElement | null = null;
let homeRow: HTMLElement | null = null;
let homeChrome: HTMLElement[] = [];
let homeResizeObserver: ResizeObserver | null = null;
const HEADER_SELECTOR = "header[role='banner'], nav[aria-label='Primary' i], nav[aria-label='Principal' i]";
const correctedTabs = new WeakSet<HTMLElement>();

export const X_HOME_STYLE = `
  ${X_USAGE_STYLE}
  html[${X_LAYOUT_ATTR}] {
    --guardrail-post-width: min(40rem, calc(100vw - 2rem));
    --guardrail-home-line: color-mix(in srgb, CanvasText 15%, Canvas);
    --guardrail-home-panel: color-mix(in srgb, CanvasText 3%, Canvas);
    --guardrail-home-footer: 42px;
  }
  html[${X_HOME_ATTR}] { overscroll-behavior: none; }
  html[${X_LAYOUT_ATTR}] body {
    background: var(--guardrail-home-panel);
  }
  html[${X_HOME_ATTR}][${ACTIVE_ATTR}],
  html[${X_HOME_ATTR}][${ACTIVE_ATTR}] body {
    overflow: hidden !important;
  }
  html[${X_LAYOUT_ATTR}] main {
    display: block !important;
    width: 100% !important;
    max-width: none !important;
    margin-inline: auto !important;
    flex: 1 1 auto !important;
  }
  html[${X_LAYOUT_ATTR}] [${PRIMARY_ATTR}] {
    width: var(--guardrail-post-width) !important;
    max-width: var(--guardrail-post-width) !important;
    margin-inline: auto !important;
    border-inline: none !important;
    padding-block: 0 !important;
    justify-content: flex-start !important;
    flex: 0 1 auto !important;
  }
  html[${X_LAYOUT_ATTR}] [${PRIMARY_ATTR}]:not(main) > :has([${TABS_ATTR}]) {
    width: 100%;
  }
  html[${X_LAYOUT_ATTR}] main > :has([${PRIMARY_ATTR}]) {
    width: 100% !important;
    max-width: none !important;
    margin-inline: auto !important;
  }
  html[${X_LAYOUT_ATTR}] [${HIDDEN_ATTR}],
  html[${X_HOME_ATTR}] [${HOME_HIDDEN_ATTR}],
  html[${X_LAYOUT_ATTR}] :is([data-testid='sidebarColumn'], aside[aria-label='Timeline: Trending now']),
  html[${X_HOME_ATTR}] [${PRIMARY_ATTR}] :is(${NEW_POSTS_SELECTOR}):not(:is(${X_CARD_SELECTOR}) *) {
    display: none !important;
  }
  html[${X_LAYOUT_ATTR}] [${NAV_ATTR}] {
    position: fixed !important;
    top: 1rem;
    left: max(.75rem, calc((100vw - 69rem) / 2));
    width: auto !important;
    max-width: min(13rem, calc((100vw - var(--guardrail-post-width)) / 2 - 1.5rem)) !important;
    z-index: 5;
  }
  html[${X_LAYOUT_ATTR}] ${NAV_CONTROL} {
    display: flex;
    align-items: center;
    gap: .75rem;
    width: fit-content;
    padding: .65rem .8rem;
    border-radius: 999px;
    border: 0;
    background: transparent;
    color: inherit;
    text-decoration: none;
    font: inherit;
    font-size: 1rem;
    white-space: nowrap;
    cursor: pointer;
  }
  html[${X_LAYOUT_ATTR}] ${NAV_CONTROL} svg { flex: none; }
  html[${X_LAYOUT_ATTR}] ${NAV_CONTROL}:hover { background: var(--guardrail-home-line); }
  html[${X_LAYOUT_ATTR}] [${SEARCH_ATTR}] { position: relative; }
  html[${X_LAYOUT_ATTR}] [${SEARCH_ATTR}] form {
    position: absolute;
    z-index: 1;
    top: 100%;
    padding: .45rem;
    border: 1px solid var(--guardrail-home-line);
    border-radius: .75rem;
    background: Canvas;
  }
  html[${X_LAYOUT_ATTR}] [${SEARCH_ATTR}] input {
    box-sizing: border-box;
    width: min(11rem, calc(100vw - 3rem));
    padding: .4rem .5rem;
    border-radius: .4rem;
    border: 1px solid var(--guardrail-home-line);
    background: var(--guardrail-home-panel);
    color: CanvasText;
    font: 400 .875rem/1.25 system-ui, sans-serif;
  }
  @media (max-width: 1080px) {
    html[${X_LAYOUT_ATTR}] ${NAV_CONTROL} span { display: none; }
  }
  html[${X_LAYOUT_ATTR}] :is([data-testid*='grok' i][data-testid*='drawer' i], [data-testid*='chat' i][data-testid*='drawer' i],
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
    position: absolute !important;
    inset: auto 1rem 0;
    margin: 0 !important;
    height: var(--guardrail-home-footer);
    visibility: hidden !important;
  }
  html[${X_HOME_ATTR}] [${ACTIONS_ATTR}] {
    box-sizing: border-box;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: .25rem;
    min-height: var(--guardrail-home-footer);
    margin: 0 !important;
    padding: .2rem .8rem;
    border: 1px solid var(--guardrail-home-line);
    border-top: 0;
    border-radius: 0 0 1.25rem 1.25rem;
    background: Canvas;
    color: color-mix(in srgb, CanvasText 58%, Canvas);
    position: relative;
    z-index: 1;
    translate: 0 var(${OFFSET_PROPERTY}, 0px);
  }
  html[${X_HOME_ATTR}] [${ACTIONS_ATTR}] button {
    display: inline-flex;
    align-items: center;
    gap: .3rem;
    min-height: 2.15rem;
    padding: .3rem .5rem;
    border: 0;
    border-radius: 999px;
    background: transparent;
    color: inherit;
    font: 400 .8125rem/1.25 system-ui, sans-serif;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    cursor: pointer;
  }
  html[${X_HOME_ATTR}] [${ACTIONS_ATTR}] button:hover {
    color: #1d9bf0;
    background: color-mix(in srgb, currentColor 10%, transparent);
  }
  html[${X_HOME_ATTR}] [${ACTIONS_ATTR}] button[data-action='repost']:hover { color: #00a67b; }
  html[${X_HOME_ATTR}] [${ACTIONS_ATTR}] button[data-action='like']:is(:hover, [data-selected]) { color: #f91880; }
  html[${X_HOME_ATTR}] [${ACTIONS_ATTR}] button[data-action='like'][data-selected] path { fill: currentColor; }
  html[${X_HOME_ATTR}] [${ACTIONS_ATTR}] button:disabled { cursor: default; }
  html[${X_HOME_ATTR}] [${ACTIONS_ATTR}] button[hidden] { display: none; }
  html[${X_HOME_ATTR}] [${ACTIONS_ATTR}] button:only-of-type { margin-inline: auto; }
  @media (max-width: 520px) {
    html[${X_HOME_ATTR}] [${ACTIONS_ATTR}] button[data-action='feedback'] span { display: none; }
  }
  @media (max-width: 860px) {
    html[${X_LAYOUT_ATTR}] [${NAV_ATTR}] {
      position: relative !important;
      top: auto;
      left: auto;
      margin-inline: auto;
      max-width: var(--guardrail-post-width) !important;
    }
  }
`;

export function hasXHomeNavigationMutation(records: MutationRecord[]): boolean {
  const navSelector = `${HEADER_SELECTOR}, [${TABS_ATTR}], ${NEW_POSTS_SELECTOR}`;
  const bannerSelector = `[${PRIMARY_ATTR}] :is(button, [role='button']):not(:is(${X_CARD_SELECTOR}) *)`;
  return records.some((record) =>
    (record.target instanceof Element &&
      Boolean(record.target.closest(`${navSelector}, ${bannerSelector}`) || record.target.querySelector(`:scope > [${TABS_ATTR}]`))) ||
    Array.from(record.addedNodes).some((node) => node instanceof Element &&
      (node.matches(`${navSelector}, ${bannerSelector}`) || Boolean(node.querySelector(`${navSelector}, ${bannerSelector}`)))));
}

export function applyXHomeLayout(enabled: boolean, home = false): void {
  const root = document.documentElement;
  if (!home || !enabled) {
    root.removeAttribute(X_HOME_ATTR);
    clearXHomeActions();
  }
  if (!enabled) {
    if (!root.hasAttribute(X_LAYOUT_ATTR)) return;
    root.removeAttribute(X_LAYOUT_ATTR);
    setXUsagePanel(null);
    document.querySelectorAll(`[${SETTINGS_ATTR}], [${SEARCH_ATTR}]`).forEach((el) => el.remove());
    for (const attr of [TABS_ATTR, PRIMARY_ATTR, NAV_ATTR, HIDDEN_ATTR, HOME_HIDDEN_ATTR]) {
      document.querySelectorAll(`[${attr}]`).forEach((el) => el.removeAttribute(attr));
    }
    return;
  }

  const main = document.querySelector("main");
  const primary = document.querySelector("[data-testid='primaryColumn']") ?? main;
  if (home && primary) root.setAttribute(X_HOME_ATTR, "");
  root.setAttribute(X_LAYOUT_ATTR, "");
  primary?.setAttribute(PRIMARY_ATTR, "");
  setXUsagePanel(primary);

  for (const tablist of (home && primary ? primary.querySelectorAll("[role='tablist']") : [])) {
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
      slot.toggleAttribute(HOME_HIDDEN_ATTR, !keep(tab));
    }
    let strip: Element = tablist;
    const excluded = `article, [data-testid='cellInnerDiv'], ${COMPOSER_SELECTOR}`;
    while (strip.parentElement && strip.parentElement !== primary && !strip.parentElement.querySelector(excluded)) {
      strip = strip.parentElement;
    }
    const controls = strip.querySelectorAll("button, a[href], [role='button']");
    for (const control of controls) {
      if (!tabs.some((tab) => tab.contains(control) || control.contains(tab))) {
        control.setAttribute(HOME_HIDDEN_ATTR, "");
      }
    }
    const selected = tabs.find((tab) => tab.getAttribute("aria-selected") === "true");
    if (selected && !keep(selected) && !correctedTabs.has(selected)) {
      correctedTabs.add(selected);
      tabs.find(keep)?.click();
    }
  }
  if (home && primary) {
    for (const control of primary.querySelectorAll<HTMLElement>("button, [role='button']")) {
      if (!control.closest(X_CARD_SELECTOR) && NEW_POSTS_LABEL.test((control.getAttribute("aria-label") || control.textContent || "").trim())) {
        control.setAttribute(HOME_HIDDEN_ATTR, "");
      }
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
    const profile = keep[0];
    const nav = profile?.closest("nav") ?? header;
    if (profile && !nav.querySelector(`[${SEARCH_ATTR}]`)) nav.append(createSearch());
    if (profile && !nav.querySelector(`[${SETTINGS_ATTR}]`)) {
      const link = document.createElement("a");
      link.setAttribute(SETTINGS_ATTR, "");
      link.href = "/settings";
      link.title = "Settings and privacy";
      link.setAttribute("aria-label", link.title);
      const label = document.createElement("span");
      label.textContent = link.title;
      link.append(makeIcon("settings"), label);
      nav.append(link);
    }
    header.toggleAttribute(HIDDEN_ATTR, keep.length === 0);
    header.toggleAttribute(NAV_ATTR, keep.length > 0);
    for (const control of controls) {
      control.toggleAttribute(HIDDEN_ATTR, !control.matches(NAV_CONTROL) &&
        !keep.some((item) => item.contains(control) || control.contains(item)));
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

function getNativeControl(card: HTMLElement | null, action: keyof typeof NATIVE_CONTROLS): HTMLElement | undefined {
  return Array.from(card?.querySelectorAll<HTMLElement>(NATIVE_CONTROLS[action]) ?? [])
    .find((control) => control.closest(X_CARD_SELECTOR) === card);
}

function syncNativeMetrics(card: HTMLElement | null, footer: HTMLElement): void {
  for (const action of ["repost", "like", "views"] as const) {
    const button = footer.querySelector<HTMLButtonElement>(`[data-action='${action}']`)!;
    const source = getNativeControl(card, action);
    button.hidden = !source && action !== "like";
    button.disabled = !source && action !== "like";
    const metric = (source?.textContent ?? "").match(/\p{N}+(?:[\s.,]*\p{N}+)*(?:\s?\p{L}+(?=\s|$))?/u)?.[0] ?? "";
    const label = button.querySelector("span")!;
    if (label.textContent !== metric) label.textContent = metric;
    const selected = source?.getAttribute("aria-pressed") === "true" || source?.getAttribute("data-testid") === "unlike";
    button.toggleAttribute("data-selected", selected);
    if (metric) button.setAttribute("aria-description", metric);
    else button.removeAttribute("aria-description");
  }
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
    const actions: { icon: ActionIcon; label: string; text?: string; run: () => void }[] = [
      { icon: "repost", label: "Repost", run: () => getNativeControl(homeCard, "repost")?.click() },
      { icon: "like", label: "Like", run: () => onDecision("like") },
      { icon: "views", label: "Views", run: () => getNativeControl(homeCard, "views")?.click() },
      { icon: "feedback", label: "Not interested", text: "Not interested", run: () => onDecision("notInterested") },
      { icon: "next", label: "Next", text: "Next", run: onNext }
    ];
    for (const { icon, label, text, run } of actions) {
      const button = document.createElement("button");
      button.type = "button";
      button.title = label;
      button.setAttribute("aria-label", label);
      button.dataset.action = icon;
      const caption = document.createElement("span");
      caption.textContent = text ?? "";
      button.append(makeIcon(icon), caption);
      button.addEventListener("click", (event) => {
        event.stopPropagation();
        if (event.isTrusted) run();
      });
      homeActions.append(button);
    }
  }
  document.documentElement.setAttribute(ACTIVE_ATTR, "");
  syncNativeMetrics(card, homeActions);
  for (const button of homeActions.querySelectorAll<HTMLButtonElement>("[data-action='like'], [data-action='feedback']")) {
    button.hidden = !card;
  }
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
