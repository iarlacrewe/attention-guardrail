import { KEY_BINDINGS } from "@/shared/constants";

export interface KeyboardHandlers {
  isActive?: () => boolean;
  shouldScroll?: (origin: EventTarget | null, key: string) => boolean;
  onNext: () => void;
  onPrevious: () => void;
  onBookmark: () => void;
  onNotInterested: () => void;
  onLike?: () => void;
  onOpenPost: () => void;
}

const SHORTCUTS: [readonly string[], Exclude<keyof KeyboardHandlers, "isActive" | "shouldScroll">][] = [
  [KEY_BINDINGS.next, "onNext"],
  [KEY_BINDINGS.previous, "onPrevious"],
  [KEY_BINDINGS.bookmark, "onBookmark"],
  [KEY_BINDINGS.notInterested, "onNotInterested"],
  [KEY_BINDINGS.like, "onLike"],
  [KEY_BINDINGS.openPost, "onOpenPost"]
];

// True where the page needs the key itself: a text field, or one of X's open menus or dialogs.
export function ownsKeys(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }

  const tagName = target.tagName.toLowerCase();
  return target.isContentEditable || tagName === "input" || tagName === "textarea" || tagName === "select" ||
    Boolean(target.closest("[role='menu'], [role='dialog']"));
}

export function installKeyboardShortcuts(handlers: KeyboardHandlers): () => void {
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.isTrusted === false || handlers.isActive?.() === false) {
      return;
    }
    // Events from the overlay's shadow root are retargeted to its host, so read the real origin.
    const origin = event.composedPath()[0] ?? event.target;
    if (ownsKeys(origin) || event.metaKey || event.ctrlKey || event.altKey) {
      return;
    }
    if (handlers.shouldScroll?.(origin, event.key)) {
      event.stopPropagation();
      return;
    }

    const shortcut = SHORTCUTS.find(([keys]) => keys.includes(event.key));
    const handler = shortcut && handlers[shortcut[1]];
    if (!handler) {
      return;
    }

    event.preventDefault();
    // X binds these keys to its own shortcuts, which would scroll the feed out from under the session.
    event.stopPropagation();
    if (!event.repeat) handler();
  };

  window.addEventListener("keydown", onKeyDown, { capture: true });

  return () => {
    window.removeEventListener("keydown", onKeyDown, { capture: true });
  };
}
