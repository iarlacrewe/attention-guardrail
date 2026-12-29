import { COMPOSER_SELECTOR, detectHomeTab, homeTabs, HOME_TAB_SELECTOR, isXHomeSurfaceReady, xPrimary } from "@/adapters/x-surface";
import { X_CARD_SELECTOR } from "@/adapters/x-dom";
import { createHomeIcon, createSettingsIcon, readXIcon, replaceIcon } from "./x-icons";
import { XReaderViewport, X_READER_STYLE } from "./x-reader";
import { setXUsagePanel, X_USAGE_STYLE } from "./x-usage";
import { ACTIONS_ATTR, createXPostControls, installXPostMenu, syncXPostControls, X_POST_CONTROLS_STYLE } from "./x-post-controls";

import type { Conversation, PostDecision } from "@/types/adapter";

export const X_HOME_ATTR = "data-focusdeck-home";
export const X_LAYOUT_ATTR = "data-guardrail-x-layout";
const TABS_ATTR = "data-focusdeck-home-tabs";
const PRIMARY_ATTR = "data-focusdeck-home-primary";
const NAV_ATTR = "data-focusdeck-home-nav";
const HOME_HIDDEN_ATTR = "data-guardrail-home-hidden";
const TAB_BRANCH_ATTR = "data-guardrail-home-tab-branch";
const TAB_ALLOWED_ATTR = "data-guardrail-home-tab-allowed";
const NATIVE_NAV_ATTR = "data-guardrail-native-sidebar";
const NAV_ITEM_ATTR = "data-guardrail-nav-item";
const SETTINGS_COLUMNS_ATTR = "data-guardrail-settings-columns";
const MEDIA_ATTR = "data-guardrail-media";
const OVERLAY_ATTR = "data-guardrail-native-overlay";
const MODAL_ATTR = "data-guardrail-native-modal";
const PROFILE_SELECTOR = "a[data-testid='AppTabBar_Profile_Link'], a[data-slot='profile-link']";
const HEADER_SELECTOR = "header, [role='banner'], [data-app-frame-nav], nav[aria-label='Primary' i], nav[aria-label='Principal' i], [data-testid='primaryNavigation'], [role='navigation'][aria-label='Primary' i]";
const POST_TRIGGER_SELECTOR = "[data-testid='SideNav_NewTweet_Button'], [data-testid='SideNav_AccountSwitcher_Button'], a[href='/compose/post'], a[href^='/compose/post?']";
const NEW_POSTS_SELECTOR = "[data-testid='pillButton'], [data-testid='newPostsPill'], [data-testid='showMorePosts']";
const NEW_POSTS_LABEL = /^(?:(?:show|view)\s+(?:[\d,.]+\s+)?(?:(?:new|more)\s+)?posts|mostrar\s+(?:[\d.,]+\s+)?(?:posts|publicaciones|nuevos posts))\b/i;
const NATIVE_ACTION_SELECTOR = "[role='group']:has([data-testid='like'], [data-testid='unlike'], [data-testid='reply'], [data-testid='retweet'], [data-engagement-action])";
function createSidebarLink(label: string, href: string): HTMLAnchorElement {
  const link = document.createElement("a");
  link.href = href;
  link.setAttribute(NAV_ITEM_ATTR, "");
  link.setAttribute("aria-label", label);
  const caption = document.createElement("span");
  caption.textContent = label;
  link.append(caption);
  return link;
}
let homeActions: HTMLElement | null = null;
let viewport: XReaderViewport | null = null;
let homeCard: HTMLElement | null = null;
let sideNav: HTMLElement | null = null;
let nativeProfile: HTMLAnchorElement | null = null;
let activeTabStrip: HTMLElement | null = null;
let activePrimary: Element | null = null;
let correctedTab: HTMLElement | null = null;
let postMenu: ReturnType<typeof installXPostMenu> | null = null;

export const X_HOME_STYLE = `
  ${X_USAGE_STYLE}
  ${X_POST_CONTROLS_STYLE}
  ${X_READER_STYLE}
  html[${X_LAYOUT_ATTR}] {
    --guardrail-post-width: min(40rem, calc(100vw - 2rem));
    --guardrail-home-line: color-mix(in srgb, var(--guardrail-native-ink, CanvasText) 15%, var(--guardrail-native-surface, Canvas));
    --guardrail-home-panel: color-mix(in srgb, var(--guardrail-native-ink, CanvasText) 3%, var(--guardrail-native-surface, Canvas));
    --guardrail-home-footer: 42px;
  }
  html[${X_HOME_ATTR}] { overscroll-behavior: none; }
  html[${X_LAYOUT_ATTR}] :is([${NAV_ATTR}], [${ACTIONS_ATTR}], [data-guardrail-usage]) {
    font-family: var(--guardrail-native-font, system-ui, sans-serif);
  }
  html[${X_LAYOUT_ATTR}] main {
    display: block !important;
    width: 100% !important;
    max-width: none !important;
    margin-inline: auto !important;
    flex: 1 1 auto !important;
  }
  html[${X_LAYOUT_ATTR}] [data-app-frame] { width: 100% !important; max-width: none !important; }
  html[${X_LAYOUT_ATTR}] [data-app-frame] :has(> main[${PRIMARY_ATTR}]) {
    display: block !important;
    grid-column: 1 / -1 !important;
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
  html[${X_LAYOUT_ATTR}] :is([${NATIVE_NAV_ATTR}], [data-testid='sidebarColumn'], aside:not(main aside, [role='dialog'] aside), [data-slot='xds-dock']),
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
    color: var(--guardrail-native-ink, CanvasText);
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
  html[${SETTINGS_COLUMNS_ATTR}] main {
    width: calc(100% - var(--guardrail-settings-left) - 1rem) !important;
    max-width: none !important;
    margin-inline: var(--guardrail-settings-left) 1rem !important;
  }
  html[${SETTINGS_COLUMNS_ATTR}] {
    --guardrail-settings-left: max(12rem, calc((100vw - 69rem) / 2 + 12rem));
  }
  html[${SETTINGS_COLUMNS_ATTR}] main > div {
    width: 100% !important;
    max-width: 100% !important;
  }
  html[${SETTINGS_COLUMNS_ATTR}] main section[role='region'] {
    min-width: 0 !important;
    flex: 1 1 0 !important;
  }
  html[${MEDIA_ATTR}] {
    --guardrail-media-left: max(12rem, calc((100vw - 69rem) / 2 + 12rem));
    --guardrail-media-top: 0px;
  }
  html:is([${MEDIA_ATTR}], [${MODAL_ATTR}]) [${NAV_ATTR}] { background: var(--guardrail-native-surface, Canvas); border-radius: 1rem; }
  html[${MODAL_ATTR}] { --guardrail-modal-left: max(12rem, calc((100vw - 69rem) / 2 + 12rem)); }
  html[${MODAL_ATTR}] [data-slot='xds-modal-viewport'] {
    padding-inline: var(--guardrail-modal-left) 1rem !important;
  }
  html[${MODAL_ATTR}] [data-slot='xds-modal-surface'] { contain: none !important; overflow: visible !important; }
  html[${MODAL_ATTR}] [${NAV_ATTR}] { z-index: 60; pointer-events: auto; }
  html[${OVERLAY_ATTR}] [data-guardrail-usage] { display: none !important; }
  html[${MEDIA_ATTR}] [role='dialog']:not(:has([role='dialog'])) {
    position: absolute !important;
    inset: var(--guardrail-media-top) 0 0 var(--guardrail-media-left) !important;
    width: auto !important;
    min-width: 0 !important;
    max-width: none !important;
    margin: 0 !important;
  }
  html[${MEDIA_ATTR}] [data-testid='swipe-to-dismiss'] > div { max-width: 100% !important; }
  html[${MEDIA_ATTR}] [data-testid='swipe-to-dismiss'] img { object-fit: contain !important; }
  @media (max-width: 1080px) {
    html[${SETTINGS_COLUMNS_ATTR}] { --guardrail-settings-left: 5rem; }
    html[${MEDIA_ATTR}] { --guardrail-media-left: 5rem; }
    html[${MODAL_ATTR}] { --guardrail-modal-left: 5rem; }
    html[${X_LAYOUT_ATTR}] [${NAV_ITEM_ATTR}]:has(svg) span { display: none; }
    html[${X_LAYOUT_ATTR}] [${NAV_ITEM_ATTR}]:not(:has(svg)) { font-size: .875rem; }
  }
  html[${X_LAYOUT_ATTR}] :is([data-testid*='grok' i][data-testid*='drawer' i], [data-testid*='chat' i][data-testid*='drawer' i],
     [data-testid*='message' i][data-testid*='drawer' i], [data-testid*='dmDrawer' i],
     [aria-label='Grok' i], [aria-label='Chat' i], [aria-label='Messages' i],
     [aria-label='Mensajes' i], a[href='/grok'], a[href='/messages']):not([${PRIMARY_ATTR}] *, [role='menu'] *) {
    display: none !important;
  }
  html[${X_HOME_ATTR}] :is([data-focusdeck-focused='true'], [data-guardrail-companion]) ${NATIVE_ACTION_SELECTOR} {
    position: absolute !important;
    inset: auto 1rem 0;
    margin: 0 !important;
    height: var(--guardrail-home-footer);
    visibility: hidden !important;
  }
  @media (max-width: 860px) {
    html[${SETTINGS_COLUMNS_ATTR}] { --guardrail-settings-left: .5rem; }
    html[${MEDIA_ATTR}] { --guardrail-media-left: 0px; --guardrail-media-top: 3rem; }
    html[${MODAL_ATTR}] { --guardrail-modal-left: 1rem; }
    html[${MODAL_ATTR}] [data-slot='xds-modal-viewport'] { padding-top: 3rem !important; }
    html[${X_LAYOUT_ATTR}] [${NAV_ATTR}] {
      position: relative !important;
      inset: auto;
      display: flex;
      margin-inline: auto;
      max-width: var(--guardrail-post-width) !important;
    }
    html:is([${MEDIA_ATTR}], [${MODAL_ATTR}]) [${NAV_ATTR}] {
      position: fixed !important;
      inset: 0 0 auto;
      width: var(--guardrail-post-width);
    }
  }
`;

export function hasXHomeNavigationMutation(records: MutationRecord[]): boolean {
  const controls = HOME_TAB_SELECTOR + ", button, [role='button'], a[href]";
  const landmarks = `${HEADER_SELECTOR}, ${PROFILE_SELECTOR}, [${TABS_ATTR}], [role='tablist'], ${NEW_POSTS_SELECTOR}, [data-slot='xds-modal-surface']`;
  const isChrome = (node: Element) => !node.closest(`${X_CARD_SELECTOR}, [${NAV_ATTR}], [${ACTIONS_ATTR}]`) && (
    Boolean(node.closest(landmarks)) ||
    Boolean(node.closest(`[${PRIMARY_ATTR}]`) && node.matches(controls))
  );
  return records.some((record) => {
    const target = record.target instanceof Element ? record.target : record.target.parentElement;
    if (target && isChrome(target)) return true;
    return Array.from(record.addedNodes).some((node) => node instanceof Element &&
      !node.closest(`[${NAV_ATTR}], [${ACTIONS_ATTR}]`) &&
      (isChrome(node) || Boolean(node.querySelector(landmarks)) ||
        Boolean(node.closest(`[${PRIMARY_ATTR}]`) && node.querySelector(controls))));
  });
}

function syncSidebar(): void {
  const headers = Array.from(document.querySelectorAll<HTMLElement>(HEADER_SELECTOR)).filter((header) =>
    !header.closest(`main, [${NAV_ATTR}]`));
  nativeProfile = document.querySelector<HTMLAnchorElement>(PROFILE_SELECTOR) ??
    headers.flatMap((header) => Array.from(header.querySelectorAll<HTMLAnchorElement>("a[href]")))
      .find((link) => /^(profile|perfil|profiel)$/i.test((link.getAttribute("aria-label") || link.textContent || "").trim())) ?? nativeProfile;
  const nativeShell = nativeProfile?.closest("header, [role='banner'], aside, nav, [role='navigation']");
  nativeShell?.setAttribute(NATIVE_NAV_ATTR, "");

  if (!sideNav) {
    sideNav = document.createElement("nav");
    sideNav.setAttribute(NAV_ATTR, "");
    sideNav.setAttribute("aria-label", "Primary");
    const home = createSidebarLink("Home", "/home");
    const search = createSidebarLink("Search", "/explore");
    const settings = createSidebarLink("Settings", "/settings");
    const profile = document.createElement("a");
    profile.setAttribute("data-guardrail-profile", "");
    profile.setAttribute(NAV_ITEM_ATTR, "");
    profile.addEventListener("click", (event) => {
      if (!event.isTrusted || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey ||
          !nativeProfile?.isConnected) return;
      event.preventDefault();
      nativeProfile.click();
    });
    profile.append(document.createElement("span"));
    sideNav.append(home, search, settings, profile);
    document.body.prepend(sideNav);
  }
  if (!sideNav.isConnected) document.body.prepend(sideNav);
  const modal = document.querySelector<HTMLElement>("[data-slot='xds-modal-surface'][role='dialog']");
  document.documentElement.toggleAttribute(MODAL_ATTR, Boolean(modal));
  const host = modal ?? document.body;
  if (sideNav.parentElement !== host) host.append(sideNav);
  if (sideNav.hasAttribute("data-base-ui-inert")) {
    sideNav.removeAttribute("data-base-ui-inert");
    sideNav.removeAttribute("aria-hidden");
  }
  const profile = sideNav.querySelector<HTMLAnchorElement>("[data-guardrail-profile]")!;
  const label = nativeProfile?.getAttribute("aria-label") || nativeProfile?.textContent?.trim() || "Profile";
  const href = nativeProfile?.origin === location.origin ? nativeProfile.href : "";
  profile.hidden = !href;
  if (href && profile.href !== href) profile.href = href;
  if (profile.getAttribute("aria-label") !== label) profile.setAttribute("aria-label", label);
  const caption = profile.querySelector("span")!;
  if (caption.textContent !== label) caption.textContent = label;
  replaceIcon(profile, readXIcon(nativeProfile));
  const searchSource = headers.map((header) => header.querySelector("a[href='/explore'], a[href='/search'], [data-testid='AppTabBar_Explore_Link']")).find(Boolean);
  const settingsSource = headers.map((header) => header.querySelector("a[href='/settings'], [data-testid='AppTabBar_Settings_Link']")).find(Boolean);
  replaceIcon(sideNav.querySelector("a[href='/home']")!, createHomeIcon());
  replaceIcon(sideNav.querySelector("a[href='/explore']")!, readXIcon(searchSource));
  replaceIcon(sideNav.querySelector("a[href='/settings']")!, readXIcon(settingsSource) ?? createSettingsIcon());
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
  // A remounted switcher can inherit our old strip's filtering before it has any allowed branches.
  if (activeTabStrip && activeTabStrip.querySelectorAll(`[${TAB_ALLOWED_ATTR}]`).length !== 2) clearTabStrip();
  const candidates = homeTabs(primary);
  const forYouTabs = candidates.filter((tab) => detectHomeTab(tab) === "forYou");
  const followingTabs = candidates.filter((tab) => detectHomeTab(tab) === "following");
  if (forYouTabs.length !== 1 || followingTabs.length !== 1) { clearTabStrip(); return; }
  const [forYou] = forYouTabs;
  const [following] = followingTabs;
  let strip = forYou.parentElement;
  while (strip && strip !== primary && !strip.contains(following)) strip = strip.parentElement;
  if (!strip || strip === primary) { clearTabStrip(); return; }

  // The wider header can include X's logo link with aria-current="page".
  const tabGroup = strip;
  const excluded = `${X_CARD_SELECTOR}, article, [data-testid='cellInnerDiv'], ${COMPOSER_SELECTOR}`;
  if (strip.querySelector(excluded)) { clearTabStrip(); return; }
  while (strip.parentElement && strip.parentElement !== primary && !strip.parentElement.querySelector(excluded)) {
    strip = strip.parentElement;
  }

  if (strip !== activeTabStrip) clearTabStrip();
  activeTabStrip = strip;
  strip.setAttribute(TABS_ATTR, "");
  const allowed = new Set([forYou, following]);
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
  const selected = candidates.find((tab) => tabGroup.contains(tab) &&
    tab.matches("[aria-selected='true'], [aria-current='page'], [data-state='active']"));
  if (selected && !allowed.has(selected)) {
    if (correctedTab !== selected) {
      correctedTab = selected;
      forYou.click();
    }
  } else {
    correctedTab = null;
  }
}

function syncNativePalette(primary: Element): void {
  const root = document.documentElement;
  const ink = getComputedStyle(primary).color;
  const nativeText = primary.querySelector("[data-testid='tweetText'], [data-slot='tweet-text'], [data-testid='tweetTextarea_0'], [data-slot='composer'] [contenteditable], textarea[aria-multiline='true']") ??
    primary.querySelector("[role='heading'], h1, h2");
  const font = nativeText ? getComputedStyle(nativeText).fontFamily : "system-ui, sans-serif";
  let surface = "Canvas";
  for (let node: Element | null = primary; node; node = node.parentElement) {
    const background = getComputedStyle(node).backgroundColor;
    if (background === "transparent" || background === "rgba(0, 0, 0, 0)") continue;
    surface = background;
    break;
  }
  for (const [property, value] of [["--guardrail-native-surface", surface], ["--guardrail-native-ink", ink], ["--guardrail-native-font", font]]) {
    if (root.style.getPropertyValue(property) !== value) root.style.setProperty(property, value);
  }
}

function setPrimary(primary: Element | null): void {
  if (activePrimary && activePrimary !== primary) {
    activePrimary.removeAttribute(PRIMARY_ATTR);
    if (!primary) {
      document.documentElement.style.removeProperty("--guardrail-native-surface");
      document.documentElement.style.removeProperty("--guardrail-native-ink");
      document.documentElement.style.removeProperty("--guardrail-native-font");
    }
  }
  activePrimary = primary;
  if (primary) {
    primary.setAttribute(PRIMARY_ATTR, "");
    syncNativePalette(primary);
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
    root.removeAttribute(SETTINGS_COLUMNS_ATTR);
    root.removeAttribute(MEDIA_ATTR);
    root.removeAttribute(OVERLAY_ATTR);
    root.removeAttribute(MODAL_ATTR);
    setPrimary(null);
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
  const nativePrimary = document.querySelector("[data-testid='primaryColumn']");
  const pathname = new URL(window.location.href).pathname;
  const settings = pathname === "/settings" || pathname.startsWith("/settings/");
  const primary = home ? xPrimary() : nativePrimary ?? main;
  root.setAttribute(X_LAYOUT_ATTR, "");
  if (settings && !nativePrimary) root.setAttribute(SETTINGS_COLUMNS_ATTR, "");
  else root.removeAttribute(SETTINGS_COLUMNS_ATTR);
  const media = /\/status\/\d+\/(?:photo|video)\/\d+\/?$/.test(pathname) ||
    /^\/[a-z\d_]{1,15}\/(?:photo|header_photo)\/?$/i.test(pathname);
  if (media) root.setAttribute(MEDIA_ATTR, "");
  else root.removeAttribute(MEDIA_ATTR);
  if (media || pathname === "/search-advanced" || pathname === "/i/display" || pathname.startsWith("/compose/")) {
    root.setAttribute(OVERLAY_ATTR, "");
  } else root.removeAttribute(OVERLAY_ATTR);
  setPrimary(settings && !nativePrimary ? null : primary);
  if (settings && !nativePrimary && primary) syncNativePalette(primary);
  setXUsagePanel(settings ? null : primary);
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

function getHomeChrome(primary: HTMLElement | null): HTMLElement[] {
  if (!primary) return [];
  const tabs = Array.from(primary.querySelectorAll<HTMLElement>(`[${TABS_ATTR}]`));
  const controls = Array.from(primary.querySelectorAll<HTMLElement>(COMPOSER_SELECTOR)).filter((control) => !control.closest(X_CARD_SELECTOR));
  if (!controls.length) return tabs;

  // Measure the whole composer, including its toolbar and attachment preview.
  let composer: HTMLElement | null = null;
  for (let node = controls[0].parentElement; node && node !== primary; node = node.parentElement) {
    if (node.querySelector(`[${TABS_ATTR}], ${X_CARD_SELECTOR}`)) break;
    if (controls.every((control) => node.contains(control))) composer = node;
  }
  return [...tabs, ...(composer ? [composer] : controls)];
}

function currentHomeCard(): HTMLElement | null {
  return homeCard?.isConnected && homeCard.hasAttribute("data-focusdeck-focused") && isXHomeSurfaceReady() ? homeCard : null;
}

export function clearXHomeActions(): void {
  postMenu?.dispose();
  postMenu = null;
  viewport?.destroy();
  viewport = null;
  homeCard = null;
  homeActions = null;
}

export function syncXHomeActions(
  card: HTMLElement | null,
  identity: string,
  onDecision: (decision: PostDecision) => void,
  onNext: () => void,
  onStatus: (message: string) => void,
  conversation?: Conversation
): void {
  const primary = document.querySelector<HTMLElement>(`[${PRIMARY_ATTR}]`);
  if (!primary) return;

  if (!homeActions) {
    homeActions = createXPostControls(currentHomeCard, (decision) => {
      if (decision === "notInterested") postMenu?.close();
      onDecision(decision);
    }, onNext);
    viewport = new XReaderViewport(homeActions);
  }
  if (homeCard !== card) {
    postMenu?.dispose();
    postMenu = card ? installXPostMenu(currentHomeCard, onStatus) : null;
  }
  homeCard = card;
  syncXPostControls(card, homeActions);
  const position = conversation ? conversation.ids.indexOf(identity) + 1 : 0;
  const label = homeActions.querySelector<HTMLElement>("[data-guardrail-conversation-label]")!;
  label.hidden = !conversation;
  if (conversation) label.textContent = `Post ${position} of ${conversation.ids.length}`;
  viewport?.render(primary, conversation?.element ?? card, identity, getHomeChrome(primary), conversation ? card : null);
}
