import { findPostMenuButton, isXFeedbackMenuItem, resolveCardPermalink } from "@/adapters/x-adapter";
import { X_CARD_SELECTOR, X_QUOTE_SELECTOR } from "@/adapters/x-dom";
import type { PostDecision } from "@/types/adapter";

export const ACTIONS_ATTR = "data-focusdeck-home-actions";
const ACTION_ROW_ATTR = "data-guardrail-action-row";
const METADATA_ATTR = "data-guardrail-post-metadata";
const SHARE_ATTR = "data-guardrail-share-item";
const REPLACED_ATTR = "data-guardrail-replaced-menu-item";
const MENU_SELECTOR = "[role='menu'], [data-testid='Dropdown'], [data-slot='xds-menu-content']";
const NATIVE = {
  repost: "[data-testid='retweet'], [data-testid='unretweet'], :is([data-engagement-action='retweet'], [data-engagement-action='repost']) button, button:is([data-engagement-action='retweet'], [data-engagement-action='repost'])",
  like: "[data-testid='like'], [data-testid='unlike'], [data-engagement-action='like'] button, button[data-engagement-action='like']",
  bookmark: "[data-testid='bookmark'], [data-testid='removeBookmark'], [data-testid='unbookmark'], [data-engagement-action='bookmark'] button, button[data-engagement-action='bookmark']",
  share: "[data-testid='share'], button[data-engagement-action='share'], [data-engagement-action='share'] button",
  views: "a[href$='/analytics'], a[href*='/analytics?'], [data-testid='tweetViewCount'], [data-engagement-action='view'], [data-engagement-action='views']"
};
type NativeControl = keyof typeof NATIVE;

const ICONS = {
  repost: "m8 3-5 5m0 0h9M3 8l5 5M3 8v9a2 2 0 0 0 2 2h7m4 2 5-5m0 0h-9m9 0-5-5m5 5V7a2 2 0 0 0-2-2h-7",
  like: "M12 20l-1-.8C5.7 15 3 12.4 3 8.8A4.8 4.8 0 0 1 12 6a4.8 4.8 0 0 1 9 2.8c0 3.6-2.7 6.2-8 10.4z",
  dislike: "M12 2.5a9.5 9.5 0 1 0 0 19 9.5 9.5 0 0 0 0-19ZM9 9v1m6-1v1m-7 6a4.5 4.5 0 0 1 8 0",
  bookmark: "M6 3h12a1 1 0 0 1 1 1v17l-7-4.5L5 21V4a1 1 0 0 1 1-1z",
  next: "M4 12h15m-6-6 6 6-6 6",
  share: "M12 15V3m-5 5 5-5 5 5M4 14v5a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-5",
  search: "M16 10a6 6 0 1 1-12 0 6 6 0 0 1 12 0zm-1.5 4.5L21 21",
  settings: "M10 3h4l.6 2.6 1.8 1 2.6-.8 2 3.4-2 1.9v2l2 1.9-2 3.4-2.6-.8-1.8 1L14 21h-4l-.6-2.6-1.8-1-2.6.8-2-3.4 2-1.9v-2L3 9.2l2-3.4 2.6.8 1.8-1L10 3zm2 6a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  profile: "M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4 21a8 8 0 0 1 16 0z"
};
type Icon = keyof typeof ICONS;
const svgNamespace = "http://www.w3.org/2000/svg";
const glyphAttributes = ["d", "transform", "fill-rule", "clip-rule", "stroke-width", "stroke-linecap",
  "stroke-linejoin", "cx", "cy", "r", "rx", "ry", "x", "y", "width", "height", "points", "x1", "x2", "y1", "y2"];
const numberPattern = String.raw`\p{N}+(?:[.,\p{Zs}]\p{N}+)*(?:\p{Zs}?(?:mil\b|mio\b|[kmb]\b))?`;
const countPattern = new RegExp(numberPattern, "iu");
const viewsPattern = new RegExp(`(${numberPattern})\\s+(?:views|visualizaciones|vistas)\\b`, "iu");
const TWITTER_ID_EPOCH = 1288834974657; // Twitter's original Snowflake generator.

export function makeXIcon(name: Icon, source?: Element | null): SVGSVGElement {
  const svg = document.createElementNS(svgNamespace, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const native = source?.querySelector("svg");
  const shapes = native?.querySelectorAll("path, circle, ellipse, line, polyline, polygon, rect");
  if (native && shapes?.length) {
    svg.setAttribute("viewBox", native.getAttribute("viewBox") ?? "0 0 24 24");
    for (const shape of shapes) {
      const glyph = document.createElementNS(svgNamespace, shape.localName);
      for (const attr of glyphAttributes) {
        const value = shape.getAttribute(attr) ?? (attr.startsWith("stroke-") ? native.getAttribute(attr) : null);
        if (value !== null) glyph.setAttribute(attr, value);
      }
      const fill = shape.getAttribute("fill") ?? native.getAttribute("fill");
      glyph.setAttribute("fill", fill === "none" ? "none" : "currentColor");
      const stroke = shape.getAttribute("stroke") ?? native.getAttribute("stroke");
      if (stroke && stroke !== "none") glyph.setAttribute("stroke", "currentColor");
      svg.append(glyph);
    }
    return svg;
  }
  const path = document.createElementNS(svgNamespace, "path");
  path.setAttribute("d", ICONS[name]);
  path.setAttribute("fill", "none");
  path.setAttribute("stroke", "currentColor");
  path.setAttribute("stroke-width", "1.7");
  path.setAttribute("stroke-linecap", "round");
  path.setAttribute("stroke-linejoin", "round");
  svg.append(path);
  return svg;
}

function isFromCard(element: Element, card: HTMLElement): boolean {
  return element.closest(X_CARD_SELECTOR) === card && !element.closest(X_QUOTE_SELECTOR);
}

function nativeControl(card: HTMLElement | null, action: NativeControl): HTMLElement | undefined {
  if (!card) return;
  return Array.from(card.querySelectorAll<HTMLElement>(NATIVE[action])).find((node) => isFromCard(node, card));
}

function nativeCount(source?: HTMLElement): string {
  return (source?.textContent?.match(countPattern) ?? source?.getAttribute("aria-label")?.match(countPattern))?.[0] ?? "";
}

function updateText(node: HTMLElement, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

function postTime(card: HTMLElement, permalink?: string): Date | null {
  const time = Array.from(card.querySelectorAll<HTMLTimeElement>("time[datetime]"))
    .find((node) => isFromCard(node, card));
  const native = Date.parse(time?.dateTime ?? "");
  if (Number.isFinite(native)) return new Date(native);
  const snowflake = permalink?.match(/\/status\/(\d{17,20})(?:$|[/?#])/)?.[1];
  if (!snowflake) return null;
  const milliseconds = Number(BigInt(snowflake) >> 22n) + TWITTER_ID_EPOCH;
  return milliseconds <= Date.now() ? new Date(milliseconds) : null;
}

function updateMetadata(card: HTMLElement | null, footer: HTMLElement): void {
  const section = footer.querySelector<HTMLElement>(`[${METADATA_ATTR}]`)!;
  section.hidden = !card;
  if (!card) return;

  const permalink = resolveCardPermalink(card);
  const time = postTime(card, permalink);
  const timeNode = section.querySelector("time")!;
  timeNode.hidden = !time;
  if (time) {
    const locale = document.documentElement.lang || undefined;
    updateText(timeNode, [
      time.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" }),
      time.toLocaleDateString(locale, { dateStyle: "medium" })
    ].join(" · "));
    timeNode.dateTime = time.toISOString();
  }

  const views = nativeControl(card, "views");
  const group = nativeControl(card, "like")?.closest("[role='group']");
  const count = nativeCount(views) ||
    group?.getAttribute("aria-label")?.match(viewsPattern)?.[1] ||
    card.getAttribute("aria-label")?.match(viewsPattern)?.[1] || "";
  const link = section.querySelector("a")!;
  const value = link.querySelector("strong")!;
  const caption = link.querySelector("span")!;
  const nativeHref = views instanceof HTMLAnchorElement && views.origin === location.origin ? views.href : "";
  if (nativeHref || permalink) link.href = nativeHref || permalink!;
  else link.removeAttribute("href");
  link.hidden = !count && !permalink;
  section.querySelector<HTMLElement>("[aria-hidden]")!.hidden = timeNode.hidden || link.hidden;
  section.hidden = timeNode.hidden && link.hidden;
  updateText(value, count);
  const viewsLabel = document.documentElement.lang.startsWith("es") ? "Visualizaciones" : "Views";
  updateText(caption, count ? ` ${viewsLabel}` : viewsLabel);
  link.title = count ? viewsLabel : "Open on X to view this post’s metrics";
}

export function createXPostControls(
  card: () => HTMLElement | null,
  onDecision: (decision: PostDecision) => void,
  onNext: () => void
): HTMLElement {
  const footer = document.createElement("div");
  footer.setAttribute(ACTIONS_ATTR, "");
  const metadata = document.createElement("div");
  metadata.setAttribute(METADATA_ATTR, "");
  const separator = document.createElement("span");
  separator.setAttribute("aria-hidden", "true");
  separator.textContent = "·";
  const views = document.createElement("a");
  views.append(document.createElement("strong"), document.createElement("span"));
  metadata.append(document.createElement("time"), separator, views);
  views.addEventListener("click", (event) => {
    const native = nativeControl(card(), "views");
    if (!event.isTrusted || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey ||
        !(native instanceof HTMLAnchorElement)) return;
    event.preventDefault();
    native.click();
  });
  const row = document.createElement("div");
  row.setAttribute(ACTION_ROW_ATTR, "");
  row.setAttribute("role", "group");
  row.setAttribute("aria-label", "Post actions");
  const actions: Array<{ name: Icon; label: string; run: () => void }> = [
    { name: "repost", label: "Repost", run: () => nativeControl(card(), "repost")?.click() },
    { name: "like", label: "Like", run: () => onDecision("like") },
    { name: "dislike", label: "Dislike", run: () => onDecision("notInterested") },
    { name: "bookmark", label: "Bookmark", run: () => nativeControl(card(), "bookmark")?.click() },
    { name: "next", label: "Next", run: onNext }
  ];
  for (const { name, label, run } of actions) {
    const button = document.createElement("button");
    button.type = "button";
    button.title = label;
    button.setAttribute("aria-label", label);
    button.dataset.action = name;
    button.append(makeXIcon(name), document.createElement("span"));
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      if (event.isTrusted) run();
    });
    row.append(button);
  }
  footer.append(metadata, row);
  return footer;
}

export function syncXPostControls(card: HTMLElement | null, footer: HTMLElement): void {
  updateMetadata(card, footer);
  const row = footer.querySelector<HTMLElement>(`[${ACTION_ROW_ATTR}]`)!;
  row.toggleAttribute("data-next-only", !card);
  for (const action of ["repost", "like", "dislike", "bookmark"] as const) {
    const button = row.querySelector<HTMLButtonElement>(`[data-action='${action}']`)!;
    button.hidden = !card;
    if (action === "dislike") continue;
    const source = nativeControl(card, action);
    button.disabled = action !== "like" && (!source || source.getAttribute("aria-disabled") === "true");
    const count = nativeCount(source);
    updateText(button.querySelector("span")!, count);
    if (count) button.setAttribute("aria-description", count);
    else button.removeAttribute("aria-description");
    const selected = source?.getAttribute("aria-pressed") === "true" ||
      /^(unlike|unretweet|removeBookmark|unbookmark)$/.test(source?.dataset.testid ?? "");
    if (action === "bookmark") button.setAttribute("aria-pressed", String(selected));
    button.toggleAttribute("data-selected", selected);
    const icon = makeXIcon(action, source);
    const current = button.querySelector("svg")!;
    if (!current.isEqualNode(icon)) current.replaceWith(icon);
  }
}

export function installXPostMenu(
  currentCard: () => HTMLElement | null,
  onStatus: (message: string) => void
) {
  let observer: MutationObserver | undefined;
  let timeout: number | undefined;
  let shareItem: HTMLButtonElement | null = null;
  let openTrigger: HTMLElement | null = null;
  let replaced: HTMLElement[] = [];

  function stopWatching(): void {
    observer?.disconnect();
    observer = undefined;
    window.clearTimeout(timeout);
  }

  function reset(): void {
    stopWatching();
    shareItem?.remove();
    shareItem = null;
    openTrigger = null;
    for (const item of replaced) item.removeAttribute(REPLACED_ATTR);
    replaced = [];
  }

  function visibleMenus(): HTMLElement[] {
    return Array.from(document.querySelectorAll<HTMLElement>(MENU_SELECTOR)).filter((menu) =>
      menu.getClientRects().length > 0 && !menu.closest("[hidden], [aria-hidden='true'], [data-state='closed']"));
  }

  function onClick(event: MouseEvent): void {
    const card = currentCard();
    if (!event.isTrusted || !card || !(event.target instanceof Element)) return;
    const trigger = findPostMenuButton(card);
    if (!trigger?.contains(event.target)) return;

    reset();
    const previous = new Set(visibleMenus());
    const permalink = resolveCardPermalink(card);
    if (!permalink && !nativeControl(card, "share")) return;
    const isCurrent = () => card === currentCard() && card.isConnected && resolveCardPermalink(card) === permalink;

    const findMenu = () => {
      if (!isCurrent()) { reset(); return; }
      const controlled = trigger.getAttribute("aria-controls");
      const menu = visibleMenus().find((candidate) =>
        (controlled && candidate.id === controlled) || !previous.has(candidate));
      const entries = Array.from(menu?.querySelectorAll<HTMLElement>("[role='menuitem']") ?? []);
      const first = entries[0];
      if (!first?.parentElement) return;
      stopWatching();

      shareItem = document.createElement("button");
      shareItem.type = "button";
      shareItem.setAttribute("role", "menuitem");
      shareItem.setAttribute(SHARE_ATTR, "");
      const source = nativeControl(card, "share");
      const label = document.createElement("span");
      label.textContent = document.documentElement.lang.startsWith("es") ? "Compartir" : "Share";
      shareItem.append(makeXIcon("share", source), label);
      shareItem.addEventListener("click", (click) => {
        if (!click.isTrusted || !isCurrent()) return;
        click.stopPropagation();
        trigger.click();
        reset();
        const native = nativeControl(card, "share");
        if (native) {
          window.requestAnimationFrame(() => { if (isCurrent() && native.isConnected) native.click(); });
        } else if (permalink && navigator.clipboard) {
          void navigator.clipboard.writeText(permalink)
            .then(() => onStatus("Post link copied."))
            .catch(() => onStatus("Couldn’t copy the post link."));
        } else {
          onStatus("This post can’t be shared here.");
        }
      });
      first.parentElement.insertBefore(shareItem, first);
      openTrigger = trigger;
      replaced = entries.filter(isXFeedbackMenuItem);
      for (const item of replaced) item.setAttribute(REPLACED_ATTR, "");
    };
    observer = new MutationObserver(findMenu);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true,
      attributeFilter: ["aria-controls", "aria-hidden", "hidden", "data-state", "style"] });
    timeout = window.setTimeout(stopWatching, 1500);
  }

  document.addEventListener("click", onClick, true);
  return {
    close() {
      if (shareItem?.getClientRects().length) openTrigger?.click();
      reset();
    },
    dispose() {
      document.removeEventListener("click", onClick, true);
      reset();
    }
  };
}

export const X_POST_CONTROLS_STYLE = `
  [${METADATA_ATTR}]:not([hidden]) {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 0 .45rem;
    padding: .7rem 1rem;
    font-size: .9375rem;
    line-height: 1.35;
  }
  [${METADATA_ATTR}] a { color: inherit; text-decoration: none; }
  [${METADATA_ATTR}] a:hover { text-decoration: underline; }
  [${METADATA_ATTR}] strong:not(:empty) { color: CanvasText; font-weight: 650; }
  [${ACTION_ROW_ATTR}] {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    min-height: var(--guardrail-home-footer);
    align-items: center;
    margin: 0;
    padding-inline: .56rem;
  }
  [${METADATA_ATTR}]:not([hidden]) + [${ACTION_ROW_ATTR}] { border-top: 1px solid var(--guardrail-home-line); }
  [${ACTION_ROW_ATTR}][data-next-only] { display: flex; justify-content: center; }
  [${ACTION_ROW_ATTR}] button {
    display: inline-flex;
    justify-self: center;
    align-items: center;
    gap: .32rem;
    min-height: 2.15rem;
    padding: .3rem .5rem;
    border: 0;
    border-radius: 999px;
    background: transparent;
    color: inherit;
    font: inherit;
    font-size: .8125rem;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    cursor: pointer;
  }
  [${ACTION_ROW_ATTR}] button:first-child { justify-self: start; }
  [${ACTION_ROW_ATTR}] button:last-child { justify-self: end; }
  [${ACTION_ROW_ATTR}] button:hover:not(:disabled) {
    color: #1d9bf0;
    background: color-mix(in srgb, currentColor 10%, transparent);
  }
  [${ACTION_ROW_ATTR}] button[data-action='repost']:is(:hover, [data-selected]):not(:disabled) { color: #00a67b; }
  [${ACTION_ROW_ATTR}] button[data-action='like']:is(:hover, [data-selected]) { color: #f91880; }
  [${ACTION_ROW_ATTR}] button[data-action='bookmark'][data-selected] { color: #1d9bf0; }
  [${ACTION_ROW_ATTR}] button[data-selected]:is([data-action='like'], [data-action='bookmark']) path { fill: currentColor; }
  [${ACTION_ROW_ATTR}] button:disabled { cursor: default; opacity: .45; }
  [${ACTION_ROW_ATTR}] button[hidden], [${REPLACED_ATTR}] { display: none !important; }
  [${ACTION_ROW_ATTR}] svg, [${SHARE_ATTR}] svg { flex: none; width: 1.25rem; height: 1.25rem; }
  [${ACTION_ROW_ATTR}] span:empty { display: none; }
  [${SHARE_ATTR}] {
    display: flex;
    width: 100%;
    align-items: center;
    gap: .75rem;
    padding: .75rem 1rem;
    background: transparent;
    border: 0;
    color: inherit;
    font: inherit;
    font-size: .9375rem;
    font-weight: 650;
    text-align: start;
    cursor: pointer;
  }
  [${SHARE_ATTR}]:hover, [${SHARE_ATTR}]:focus-visible {
    background: color-mix(in srgb, currentColor 9%, transparent);
  }
`;
