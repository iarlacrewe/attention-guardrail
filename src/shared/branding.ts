import mark from "@/icons/icon-toolbar.svg?raw";
import wordmark from "@/icons/wordmark.svg?raw";
import { EXTENSION_NAME } from "./constants";

function graphic(source: string, className: string): SVGSVGElement {
  const parsed = new DOMParser().parseFromString(source, "image/svg+xml");
  const node = document.importNode(parsed.documentElement, true) as unknown as SVGSVGElement;
  node.setAttribute("class", className);
  node.setAttribute("focusable", "false");
  return node;
}

export function createBrandMark(className: string): SVGSVGElement {
  const node = graphic(mark, className);
  node.setAttribute("aria-hidden", "true");
  return node;
}

export function createBrandWordmark(className: string): SVGSVGElement {
  const node = graphic(wordmark, className);
  node.setAttribute("role", "img");
  node.setAttribute("aria-label", EXTENSION_NAME);
  return node;
}
