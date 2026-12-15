import { ownsKeys } from "./keyboard";

const SWIPE_THRESHOLD = 60;
const GESTURE_GAP_MS = 220;

export function installTrackpadDecisions(
  isActive: () => boolean,
  onDecision: (decision: "notInterested" | "like") => void
): () => void {
  let lastWheelAt = -Infinity;
  let distance = 0;
  let committed = false;

  const onWheel = (event: WheelEvent) => {
    const origin = event.composedPath()[0];
    if (!event.isTrusted || !isActive() || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey ||
        event.deltaMode !== WheelEvent.DOM_DELTA_PIXEL || !(origin instanceof Element) || ownsKeys(origin) ||
        !origin.closest("[data-focusdeck-focused='true']") || origin.closest("video, input, [role='slider']")) return;

    const now = performance.now();
    if (now - lastWheelAt > GESTURE_GAP_MS) {
      distance = 0;
      committed = false;
    }
    lastWheelAt = now;
    if (Math.abs(event.deltaX) <= 1.5 * Math.abs(event.deltaY)) {
      distance = 0;
      return;
    }

    event.preventDefault();
    if (committed) return;
    if (Math.sign(distance) !== Math.sign(event.deltaX)) distance = 0;
    distance += event.deltaX;
    if (Math.abs(distance) < SWIPE_THRESHOLD) return;

    // Ignore momentum events from the same gesture even after the next post appears.
    committed = true;
    // With macOS natural scrolling, content moves with the fingers and the scroll delta points the other way.
    onDecision(distance > 0 ? "notInterested" : "like");
  };

  window.addEventListener("wheel", onWheel, { capture: true, passive: false });
  return () => window.removeEventListener("wheel", onWheel, true);
}
