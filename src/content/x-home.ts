import { detectHomeTab } from "./following-bypass";
import { X_CARD_SELECTOR } from "@/adapters/x-dom";
import { setXUsagePanel, X_USAGE_STYLE } from "./x-usage";
import { ACTIONS_ATTR, createXPostControls, installXPostMenu, makeXIcon, syncXPostControls, X_POST_CONTROLS_STYLE } from "./x-post-controls";

import type { PostDecision } from "@/types/adapter";

export const X_HOME_ATTR = "data-focusdeck-home";
export const X_LAYOUT_ATTR = "data-guardrail-x-layout";
const TABS_ATTR = "data-focusdeck-home-tabs";
const PRIMARY_ATTR = "data-focusdeck-home-primary";
const NAV_ATTR = "data-focusdeck-home-nav";
const HOME_HIDDEN_ATTR = "data-guardrail-home-hidden";
const ACTIVE_ATTR = "data-focusdeck-home-active";
const ROW_ATTR = "data-focusdeck-home-row";
const COMPOSER_SELECTOR = "[data-testid='tweetTextarea_0'], [data-testid='tweetButtonInline']";
const TAB_BRANCH_ATTR = "data-guardrail-home-tab-branch";
const TAB_ALLOWED_ATTR = "data-guardrail-home-tab-allowed";
const NATIVE_NAV_ATTR = "data-guardrail-native-sidebar";
const NAV_ITEM_ATTR = "data-guardrail-nav-item";
const SEARCH_ATTR = "data-guardrail-x-search";
const PROFILE_SELECTOR = "a[data-testid='AppTabBar_Profile_Link'], a[data-slot='profile-link']";
const HEADER_SELECTOR = "header, [role='banner'], nav[aria-label='Primary' i], nav[aria-label='Principal' i], [data-testid='primaryNavigation'], [role='navigation'][aria-label='Primary' i]";
const POST_TRIGGER_SELECTOR = "[data-testid='SideNav_NewTweet_Button'], [data-testid='SideNav_AccountSwitcher_Button'], a[href='/compose/post'], a[href^='/compose/post?']";
const HOME_TAB_SELECTOR = "[role='tab'], [data-slot='xds-tab'], [data-slot='xds-tabs-trigger'], button, a[href], [role='button']";
const NEW_POSTS_SELECTOR = "[data-testid='pillButton'], [data-testid='newPostsPill'], [data-testid='showMorePosts']";
const NEW_POSTS_LABEL = /^(?:(?:show|view)\s+(?:[\d,.]+\s+)?(?:(?:new|more)\s+)?posts|mostrar\s+(?:[\d.,]+\s+)?(?:posts|publicaciones|nuevos posts))\b/i;
const OFFSET_PROPERTY = "--guardrail-post-offset";
const ROW_OFFSET_PROPERTY = "--guardrail-row-offset";
const HEIGHT_PROPERTY = "--guardrail-post-height";
const POST_GAP = 8;
const NATIVE_ACTION_SELECTOR = "[role='group']:has([data-testid='like'], [data-testid='unlike'], [data-testid='reply'], [data-testid='retweet'], [data-engagement-action])";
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
  toggle.setAttribute(NAV_ITEM_ATTR, "");
  toggle.append(makeXIcon("search"), label);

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
let sideNav: HTMLElement | null = null;
let nativeProfile: HTMLAnchorElement | null = null;
let activeTabStrip: HTMLElement | null = null;
let correctedTab: HTMLElement | null = null;
let postMenu: ReturnType<typeof installXPostMenu> | null = null;

export const X_HOME_STYLE = `
  ${X_USAGE_STYLE}
  ${X_POST_CONTROLS_STYLE}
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
  html[${X_LAYOUT_ATTR}] :is([${NATIVE_NAV_ATTR}], [data-testid='sidebarColumn'], aside[aria-label='Timeline: Trending now']),
  html[${X_LAYOUT_ATTR}] :is(${POST_TRIGGER_SELECTOR}):not(main *),
  html[${X_LAYOUT_ATTR}] :is(${HEADER_SELECTOR}):not(main *, [${NAV_ATTR}]),
  html[${X_HOME_ATTR}] [${HOME_HIDDEN_ATTR}],
  html[${X_HOME_ATTR}] [${TABS_ATTR}] > :not([${TAB_BRANCH_ATTR}]),
  html[${X_HOME_ATTR}] [${TABS_ATTR}] [${TAB_BRANCH_ATTR}]:not([${TAB_ALLOWED_ATTR}]) > :not([${TAB_BRANCH_ATTR}]),
  html[${X_HOME_ATTR}] [${PRIMARY_ATTR}] :is(${NEW_POSTS_SELECTOR}):not(:is(${X_CARD_SELECTOR}) *) {
    display: none !important;
  }
  html[${X_LAYOUT_ATTR}] [${NAV_ATTR}] {
    position: fixed;
    display: grid;
    justify-items: start;
    gap: .15rem;
    inset: 1rem auto auto max(.75rem, calc((100vw - 69rem) / 2));
    max-width: calc((100vw - var(--guardrail-post-width)) / 2 - 1.5rem);
    color: CanvasText;
    z-index: 5;
  }
  html[${X_LAYOUT_ATTR}] [${NAV_ITEM_ATTR}] {
    display: flex;
    align-items: center;
    box-sizing: border-box;
    gap: 1rem;
    min-height: 3rem;
    margin: 0;
    padding: .65rem .75rem;
    border-radius: 999px;
    border: 0;
    background: transparent;
    color: inherit;
    text-decoration: none;
    font: inherit;
    font-size: 1.25rem;
    line-height: 1.2;
    white-space: nowrap;
    cursor: pointer;
  }
  html[${X_LAYOUT_ATTR}] [${NAV_ITEM_ATTR}] svg { flex: none; width: 1.625rem; height: 1.625rem; }
  html[${X_LAYOUT_ATTR}] [${NAV_ITEM_ATTR}][hidden] { display: none; }
  html[${X_LAYOUT_ATTR}] [${NAV_ITEM_ATTR}]:hover { background: var(--guardrail-home-line); }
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
    html[${X_LAYOUT_ATTR}] [${NAV_ITEM_ATTR}] span { display: none; }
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
    min-height: var(--guardrail-home-footer);
    margin: 0 !important;
    border: 1px solid var(--guardrail-home-line);
    border-top: 0;
    border-radius: 0 0 1.25rem 1.25rem;
    background: Canvas;
    color: color-mix(in srgb, CanvasText 58%, Canvas);
    position: relative;
    z-index: 1;
    translate: 0 var(${OFFSET_PROPERTY}, 0px);
  }
  @media (max-width: 860px) {
    html[${X_LAYOUT_ATTR}] [${NAV_ATTR}] {
      position: relative !important;
      inset: auto;
      display: flex;
      margin-inline: auto;
      max-width: var(--guardrail-post-width) !important;
    }
  }
`;

export function hasXHomeNavigationMutation(records: MutationRecord[]): boolean {
  const landmarks = `${HEADER_SELECTOR}, ${PROFILE_SELECTOR}, [${TABS_ATTR}], [role='tablist'], ${NEW_POSTS_SELECTOR}`;
  const isChrome = (node: Element) => !node.closest(X_CARD_SELECTOR) && (
    Boolean(node.closest(landmarks)) ||
    Boolean(node.closest(`[${PRIMARY_ATTR}]`) && node.matches(HOME_TAB_SELECTOR))
  );
  return records.some((record) => {
    const target = record.target instanceof Element ? record.target : record.target.parentElement;
    if (target && isChrome(target)) return true;
    return Array.from(record.addedNodes).some((node) => node instanceof Element &&
      !node.closest(`[${NAV_ATTR}], [${ACTIONS_ATTR}]`) &&
      (isChrome(node) || Boolean(node.querySelector(landmarks)) ||
        Boolean(node.closest(`[${PRIMARY_ATTR}]`) && node.querySelector(HOME_TAB_SELECTOR))));
  });
}

function syncSidebar(): void {
  const headers = Array.from(document.querySelectorAll<HTMLElement>(HEADER_SELECTOR)).filter((header) =>
    !header.closest(`main, [${NAV_ATTR}]`));
  nativeProfile = document.querySelector<HTMLAnchorElement>(PROFILE_SELECTOR) ??
    headers.flatMap((header) => Array.from(header.querySelectorAll<HTMLAnchorElement>("a[href]")))
      .find((link) => /^(profile|perfil)$/i.test((link.getAttribute("aria-label") || link.textContent || "").trim())) ?? null;
  const nativeShell = nativeProfile?.closest("header, [role='banner'], aside, nav, [role='navigation']");
  nativeShell?.setAttribute(NATIVE_NAV_ATTR, "");

  if (!sideNav) {
    sideNav = document.createElement("nav");
    sideNav.setAttribute(NAV_ATTR, "");
    sideNav.setAttribute("aria-label", "Primary");
    const settings = document.createElement("a");
    settings.href = "/settings";
    settings.setAttribute(NAV_ITEM_ATTR, "");
    settings.setAttribute("aria-label", "Settings");
    const label = document.createElement("span");
    label.textContent = "Settings";
    settings.append(makeXIcon("settings", headers[0]?.querySelector("a[href='/settings']")), label);
    const profile = document.createElement("a");
    profile.setAttribute("data-guardrail-profile", "");
    profile.setAttribute(NAV_ITEM_ATTR, "");
    profile.addEventListener("click", (event) => {
      if (!event.isTrusted || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey ||
          !nativeProfile?.isConnected) return;
      event.preventDefault();
      nativeProfile.click();
    });
    profile.append(makeXIcon("profile"), document.createElement("span"));
    sideNav.append(createSearch(), settings, profile);
    document.body.prepend(sideNav);
  }
  if (!sideNav.isConnected) document.body.prepend(sideNav);
  const profile = sideNav.querySelector<HTMLAnchorElement>("[data-guardrail-profile]")!;
  const label = nativeProfile?.getAttribute("aria-label") || nativeProfile?.textContent?.trim() || "Profile";
  const href = nativeProfile?.origin === location.origin ? nativeProfile.href : "";
  profile.hidden = !href;
  if (href && profile.href !== href) profile.href = href;
  if (profile.getAttribute("aria-label") !== label) profile.setAttribute("aria-label", label);
  const caption = profile.querySelector("span")!;
  if (caption.textContent !== label) caption.textContent = label;
  const icon = makeXIcon("profile", nativeProfile);
  const currentIcon = profile.querySelector("svg")!;
  if (!currentIcon.isEqualNode(icon)) currentIcon.replaceWith(icon);
}

function clearTabStrip(): void {
  if (!activeTabStrip) return;
  activeTabStrip.removeAttribute(TABS_ATTR);
  for (const node of activeTabStrip.querySelectorAll(`[${TAB_BRANCH_ATTR}], [${TAB_ALLOWED_ATTR}]`)) {
    node.removeAttribute(TAB_BRANCH_ATTR);
    node.removeAttribute(TAB_ALLOWED_ATTR);
  }
  activeTabStrip = null;
  correctedTab = null;
}

function syncHomeTabs(primary: Element): void {
  const candidates = Array.from(primary.querySelectorAll<HTMLElement>(HOME_TAB_SELECTOR))
    .filter((tab) => !tab.closest(`${X_CARD_SELECTOR}, [${ACTIONS_ATTR}]`));
  const forYou = candidates.find((tab) => detectHomeTab(tab) === "forYou");
  const following = candidates.find((tab) => detectHomeTab(tab) === "following");
  let strip = forYou && following ? forYou.parentElement : null;
  while (strip && strip !== primary && !strip.contains(following!)) strip = strip.parentElement;
  if (!strip || strip === primary) { clearTabStrip(); return; }

  const excluded = `${X_CARD_SELECTOR}, article, [data-testid='cellInnerDiv'], ${COMPOSER_SELECTOR}`;
  while (strip.parentElement && strip.parentElement !== primary && !strip.parentElement.querySelector(excluded)) {
    strip = strip.parentElement;
  }

  if (strip !== activeTabStrip) clearTabStrip();
  activeTabStrip = strip;
  strip.setAttribute(TABS_ATTR, "");
  const allowed = new Set([forYou!, following!]);
  const branches = new Set<Element>();
  for (const tab of allowed) {
    for (let node: HTMLElement | null = tab; node && node !== strip; node = node.parentElement) {
      branches.add(node);
      node.setAttribute(TAB_BRANCH_ATTR, "");
    }
    tab.setAttribute(TAB_ALLOWED_ATTR, "");
  }
  for (const old of strip.querySelectorAll<HTMLElement>(`[${TAB_BRANCH_ATTR}]`)) {
    old.toggleAttribute(TAB_BRANCH_ATTR, branches.has(old));
    old.toggleAttribute(TAB_ALLOWED_ATTR, allowed.has(old));
  }
  const selected = candidates.find((tab) => strip.contains(tab) &&
    tab.matches("[aria-selected='true'], [aria-current='page'], [data-state='active']"));
  if (selected && !allowed.has(selected)) {
    if (correctedTab !== selected) {
      correctedTab = selected;
      forYou?.click();
    }
  } else {
    correctedTab = null;
  }
}

export function applyXHomeLayout(enabled: boolean, home = false): void {
  const root = document.documentElement;
  if (!home || !enabled) {
    root.removeAttribute(X_HOME_ATTR);
    clearXHomeActions();
    clearTabStrip();
  }
  if (!enabled) {
    if (!root.hasAttribute(X_LAYOUT_ATTR)) return;
    root.removeAttribute(X_LAYOUT_ATTR);
    setXUsagePanel(null);
    sideNav?.remove();
    sideNav = null;
    nativeProfile = null;
    for (const attr of [PRIMARY_ATTR, NATIVE_NAV_ATTR, HOME_HIDDEN_ATTR]) {
      document.querySelectorAll(`[${attr}]`).forEach((el) => el.removeAttribute(attr));
    }
    return;
  }

  const main = document.querySelector("main");
  const primary = document.querySelector("[data-testid='primaryColumn']") ?? main;
  root.setAttribute(X_LAYOUT_ATTR, "");
  primary?.setAttribute(PRIMARY_ATTR, "");
  setXUsagePanel(primary);
  if (primary || document.querySelector(PROFILE_SELECTOR)) syncSidebar();

  if (!home || !primary) return;
  root.setAttribute(X_HOME_ATTR, "");
  syncHomeTabs(primary);
  for (const control of primary.querySelectorAll<HTMLElement>("button, [role='button']")) {
    if (control.closest(X_CARD_SELECTOR)) continue;
    const label = (control.getAttribute("aria-label") || control.textContent || "").trim();
    control.toggleAttribute(HOME_HIDDEN_ATTR, NEW_POSTS_LABEL.test(label));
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
  postMenu?.dispose();
  postMenu = null;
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
  onNext: () => void,
  onStatus: (message: string) => void
): void {
  if (!homeActions && !card) return;

  if (!homeActions) {
    homeActions = createXPostControls(() => homeCard, (decision) => {
      if (decision === "notInterested") postMenu?.close();
      onDecision(decision);
    }, onNext);
  }
  if (homeCard !== card) {
    postMenu?.dispose();
    postMenu = card ? installXPostMenu(() => homeCard, onStatus) : null;
  }
  document.documentElement.setAttribute(ACTIVE_ATTR, "");
  syncXPostControls(card, homeActions);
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
