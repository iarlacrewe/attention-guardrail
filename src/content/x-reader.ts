import { timelineScroller, X_CARD_SELECTOR, X_ROW_SELECTOR } from "@/adapters/x-dom";
import { ACTIONS_ATTR } from "./x-post-controls";

const READER_ATTR = "data-guardrail-reader";
const CARRIER_ATTR = "data-guardrail-reader-carrier";
const SHORT_ATTR = "data-guardrail-reader-short";
const PIN = "--guardrail-header-shift";
const SHIFT = "--guardrail-reader-shift";
const HEIGHT = "--guardrail-reader-height";
const GAP = 8;
const MIN_BODY_HEIGHT = 96;

export function isReaderArrowScroll(target: EventTarget | null, key: string): boolean {
  return (key === "ArrowDown" || key === "ArrowUp") && target instanceof HTMLElement && target.hasAttribute(READER_ATTR);
}

// A virtual row can have a fixed measured height. Project the row with its card,
// but keep the extension's controls outside of the site's clipping and stacking contexts.
function findCarrier(card: HTMLElement, column: HTMLElement): HTMLElement {
  let carrier = card;
  for (let node = card.parentElement; node && node !== column; node = node.parentElement) {
    if (node.matches(X_ROW_SELECTOR) &&
        Array.from(node.querySelectorAll(X_CARD_SELECTOR)).every((post) => card.contains(post))) carrier = node;
  }
  return carrier;
}

export const X_READER_STYLE = `
  html:has([${CARRIER_ATTR}]):not([${SHORT_ATTR}]),
  html:has([${CARRIER_ATTR}]):not([${SHORT_ATTR}]) body {
    overflow: hidden !important;
    overscroll-behavior: none;
  }
  [data-guardrail-pinned] { translate: 0 var(${PIN}, 0px) !important; z-index: 2; }
  [${CARRIER_ATTR}] { translate: 0 var(${SHIFT}, 0px) !important; z-index: 1; }
  [${CARRIER_ATTR}]:not([${READER_ATTR}]) { overflow: visible !important; }
  [${READER_ATTR}] {
    box-sizing: border-box;
    min-height: 0 !important;
    max-height: var(${HEIGHT}, none) !important;
    overflow-y: auto !important;
    overscroll-behavior-y: contain;
    scroll-padding-block: .5rem;
  }
  [${READER_ATTR}] [data-focusdeck-focused] {
    box-shadow: inset 3px 0 var(--guardrail-native-ink, CanvasText);
    background-color: color-mix(in srgb, var(--guardrail-native-ink, CanvasText) 5%, transparent);
  }
  [${READER_ATTR}]:focus-visible { outline: 2px solid Highlight !important; outline-offset: -2px; }
  [${ACTIONS_ATTR}] {
    box-sizing: border-box;
    position: fixed;
    min-height: var(--guardrail-home-footer);
    margin: 0;
    z-index: 3;
    background: var(--guardrail-native-surface, Canvas);
    color: color-mix(in srgb, var(--guardrail-native-ink, CanvasText) 58%, var(--guardrail-native-surface, Canvas));
    border-block-end: 1px solid var(--guardrail-home-line);
  }
  [${ACTIONS_ATTR}][hidden] { display: none; }
`;

export class XReaderViewport {
  private column: HTMLElement | null = null;
  private card: HTMLElement | null = null;
  private carrier: HTMLElement | null = null;
  private header: HTMLElement[] = [];
  private addedTabStop = false;
  private identity: string | null = null;
  private readOffset = 0;
  private restoreOffset = false;
  private initialMember: HTMLElement | null = null;
  private timeline: HTMLElement | null = null;
  private shortAnchor: number | null = null;

  private saveReadOffset = (): void => {
    if (this.card?.isConnected) this.readOffset = this.card.scrollTop;
  };
  private requestedFrame = 0;
  private observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => this.schedule());
  private placementObserver = new MutationObserver(() => this.schedule());

  constructor(private readonly footer: HTMLElement) {
    document.body.append(footer);
    window.addEventListener("resize", this.schedule);
    window.addEventListener("scroll", this.schedule, { passive: true, capture: true });
  }

  render(column: HTMLElement, card: HTMLElement | null, identity: string, header: HTMLElement[], member: HTMLElement | null = null): void {
    const carrier = card ? findCarrier(card, column) : null;
    const newPost = identity !== this.identity;
    const cardChanged = newPost || this.card !== card || this.carrier !== carrier;
    const layoutChanged = cardChanged || this.column !== column ||
      header.length !== this.header.length || header.some((node, index) => node !== this.header[index]);
    if (cardChanged) {
      this.saveReadOffset();
      this.releaseCard();
      if (newPost) this.readOffset = 0;
      this.initialMember = newPost ? member : null;
      this.restoreOffset = Boolean(card);
      this.identity = identity;
      this.card = card;
      this.carrier = carrier;
      if (card) {
        card.setAttribute(READER_ATTR, "");
        carrier?.setAttribute(CARRIER_ATTR, "");
        this.addedTabStop = !card.hasAttribute("tabindex");
        if (this.addedTabStop) card.tabIndex = 0;
        card.addEventListener("scroll", this.saveReadOffset, { passive: true });
      }
    }
    this.column = column;
    if (layoutChanged) this.unpinHeader();
    this.header = header;
    if (card && cardChanged) this.followTimeline(card);
    if (layoutChanged) {
      this.observer?.disconnect();
      this.placementObserver.disconnect();
      for (const node of new Set([column, this.footer, ...header, ...(carrier ? [carrier] : []), ...(card ? [card] : [])])) {
        this.observer?.observe(node);
      }
      // Virtualizers can change row position without resizing it or replacing any DOM.
      for (let node: HTMLElement | null = card; node && node !== document.body; node = node.parentElement) {
        this.placementObserver.observe(node, { attributes: true, attributeFilter: ["style", "class"] });
      }
    }
    this.layout();
  }

  private followTimeline(card: HTMLElement): void {
    const row = card.closest<HTMLElement>(X_ROW_SELECTOR);
    const previous = this.timeline;
    this.timeline = row && timelineScroller(row);
    if (!row || !this.timeline) return;
    // Moving the reader with CSS alone leaves X's virtualizer parked on the first batch.
    const delta = row.getBoundingClientRect().top - Math.max(this.timeline.getBoundingClientRect().top, window.innerHeight / 3);
    if (delta > 0) this.timeline.scrollTop += delta;
    // The reader's overflow lock can change which element X observed at mount.
    if (previous !== this.timeline) window.dispatchEvent(new Event("resize"));
  }

  private unpinHeader(): void {
    for (const node of this.header) {
      node.removeAttribute("data-guardrail-pinned");
      node.style.removeProperty(PIN);
    }
  }

  destroy(): void {
    this.unpinHeader();
    this.releaseCard();
    this.observer?.disconnect();
    this.placementObserver.disconnect();
    if (this.requestedFrame) window.cancelAnimationFrame(this.requestedFrame);
    window.removeEventListener("resize", this.schedule);
    window.removeEventListener("scroll", this.schedule, true);
    this.footer.remove();
  }

  private releaseCard(): void {
    this.card?.removeEventListener("scroll", this.saveReadOffset);
    this.card?.removeAttribute(READER_ATTR);
    this.card?.style.removeProperty(HEIGHT);
    if (this.addedTabStop) this.card?.removeAttribute("tabindex");
    this.carrier?.removeAttribute(CARRIER_ATTR);
    this.carrier?.style.removeProperty(SHIFT);
    document.documentElement.removeAttribute(SHORT_ATTR);
    this.addedTabStop = false;
    this.shortAnchor = null;
  }

  private schedule = (): void => {
    if (this.requestedFrame) return;
    this.requestedFrame = window.requestAnimationFrame(() => {
      this.requestedFrame = 0;
      this.layout();
    });
  };

  private layout(): void {
    if (!this.column?.isConnected) return;
    const { card, carrier, footer } = this;
    const root = document.documentElement;
    const viewportHeight = root.clientHeight || window.innerHeight;
    const scrollY = document.scrollingElement?.scrollTop ?? 0;
    const bounds = this.column.getBoundingClientRect();
    const usage = this.column.querySelector<HTMLElement>("[data-guardrail-usage]");
    const topInset = usage && getComputedStyle(usage).position === "sticky" ? usage.getBoundingClientRect().bottom : -scrollY;
    let bottom = Math.max(topInset, bounds.top);
    for (const node of this.header) {
      if (!node.isConnected) continue;
      if (this.timeline?.contains(node) && this.timeline.scrollTop > 0) {
        const previous = Number.parseFloat(node.style.getPropertyValue(PIN)) || 0;
        node.setAttribute("data-guardrail-pinned", "");
        setPixels(node, PIN, previous + bottom - node.getBoundingClientRect().top);
      } else if (node.hasAttribute("data-guardrail-pinned")) {
        node.removeAttribute("data-guardrail-pinned");
        node.style.removeProperty(PIN);
      }
      bottom = Math.max(bottom, node.getBoundingClientRect().bottom);
    }
    const naturalTop = bottom + GAP;
    const nativeBounds = card?.getBoundingClientRect() ?? bounds;
    setPixels(footer, "left", nativeBounds.left);
    setPixels(footer, "width", nativeBounds.width);
    // Keep the footer measurable, even when the whole reader is below the fold.
    footer.style.visibility = "visible";
    const footerHeight = footer.offsetHeight;
    const anchor = scrollY > 0 && this.shortAnchor !== null ? this.shortAnchor : naturalTop + scrollY;
    const short = Boolean(card) && anchor + MIN_BODY_HEIGHT + footerHeight + GAP > viewportHeight;
    this.shortAnchor = short ? anchor : null;
    const top = short ? anchor - scrollY : naturalTop;
    root.toggleAttribute(SHORT_ATTR, short && Boolean(card));
    if (!short && scrollY > 0 && document.scrollingElement) {
      document.scrollingElement.scrollTop = 0;
      this.schedule();
      return;
    }

    let footerTop = top;
    if (card && carrier && card.isConnected) {
      setPixels(card, HEIGHT, Math.max(MIN_BODY_HEIGHT, viewportHeight - (top + scrollY) - footerHeight - GAP));
      if (this.restoreOffset) {
        this.restoreOffset = false;
        if (this.initialMember) {
          this.readOffset = card.scrollTop + this.initialMember.getBoundingClientRect().top - card.getBoundingClientRect().top;
          this.initialMember = null;
        }
        card.scrollTop = this.readOffset;
      }
      const offset = Number.parseFloat(carrier.style.getPropertyValue(SHIFT)) || 0;
      setPixels(carrier, SHIFT, offset + top - card.getBoundingClientRect().top);
      footerTop = card.getBoundingClientRect().bottom;
    }
    setPixels(footer, "top", footerTop);
    if (footerTop + footerHeight > viewportHeight + 1 || footerTop < 0) footer.style.visibility = "hidden";
  }
}

function setPixels(element: HTMLElement, property: string, amount: number): void {
  const value = `${Math.round(amount * 100) / 100}px`;
  if (element.style.getPropertyValue(property) !== value) element.style.setProperty(property, value);
}
