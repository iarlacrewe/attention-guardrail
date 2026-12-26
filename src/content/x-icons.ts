import notInterestedSvg from "./assets/x-not-interested.svg?raw";
import homeSvg from "./assets/x-home.svg?raw";
import settingsSvg from "./assets/x-settings.svg?raw";

const SVG = "http://www.w3.org/2000/svg";
const SHAPES = new Set(["path", "circle", "ellipse", "rect", "line", "polyline", "polygon"]);
const GEOMETRY = ["d", "transform", "cx", "cy", "r", "rx", "ry", "x", "y", "width", "height", "points", "x1", "x2", "y1", "y2"];
const PAINT = ["fill-rule", "clip-rule", "fill-opacity", "stroke-opacity", "stroke-width", "stroke-linecap",
  "stroke-linejoin", "stroke-dasharray", "stroke-dashoffset", "stroke-miterlimit", "vector-effect", "opacity"];

function copyGeometry(source: Element, target: SVGElement, attributes: string[]): void {
  for (const attribute of attributes) {
    const value = source.getAttribute(attribute);
    if (value !== null) target.setAttribute(attribute, value);
  }
}

function copyShapes(source: Element, target: SVGElement): void {
  for (const child of source.children) {
    if (child.namespaceURI === SVG && child.localName === "use") {
      const href = child.getAttribute("href") ?? child.getAttributeNS("http://www.w3.org/1999/xlink", "href");
      if (!href?.startsWith("#") || !child.ownerDocument.getElementById(href.slice(1))) continue;
      const use = document.createElementNS(SVG, "use");
      use.setAttribute("href", href);
      const style = getComputedStyle(child);
      use.setAttribute("fill", style.fill === "none" ? "none" : "currentColor");
      if (style.stroke && style.stroke !== "none") use.setAttribute("stroke", "currentColor");
      copyGeometry(child, use, GEOMETRY);
      target.append(use);
      continue;
    }
    if (child.namespaceURI !== SVG || (!SHAPES.has(child.localName) && child.localName !== "g")) continue;
    const shape = document.createElementNS(SVG, child.localName);
    copyGeometry(child, shape, GEOMETRY);
    const style = getComputedStyle(child);
    for (const attribute of PAINT) {
      const value = style.getPropertyValue(attribute) || child.getAttribute(attribute);
      if (value) shape.setAttribute(attribute, value);
    }
    if (child.localName === "g") {
      copyShapes(child, shape);
    } else {
      for (const attribute of ["fill", "stroke"]) {
        const color = style.getPropertyValue(attribute) || child.getAttribute(attribute);
        // Keep the source's outline/fill structure while inheriting the control's current color.
        shape.setAttribute(attribute, !color || color === "none" || color.startsWith("url(")
          ? (attribute === "fill" && !color ? "currentColor" : "none") : "currentColor");
      }
    }
    target.append(shape);
  }
}

export function readXIcon(source?: Element | null): SVGSVGElement | null {
  const original = source?.querySelector("svg");
  if (!original) return null;
  const icon = document.createElementNS(SVG, "svg");
  icon.setAttribute("aria-hidden", "true");
  icon.setAttribute("focusable", "false");
  icon.setAttribute("viewBox", "0 0 24 24");
  copyGeometry(original, icon, ["viewBox", "preserveAspectRatio"]);
  copyShapes(original, icon);
  return icon.querySelector([...SHAPES, "use"].join(",")) ? icon : null;
}

export function replaceIcon(control: Element, next: SVGSVGElement | null): void {
  const previous = control.querySelector("svg");
  if (!next) previous?.remove();
  else if (!previous) control.prepend(next);
  else if (!previous.isEqualNode(next)) previous.replaceWith(next);
}

export function createDislikeIcon(): SVGSVGElement {
  const svg = new DOMParser().parseFromString(notInterestedSvg, "image/svg+xml");
  return document.importNode(svg.querySelector("svg")!, true);
}

export function createHomeIcon(): SVGSVGElement {
  const svg = new DOMParser().parseFromString(homeSvg, "image/svg+xml");
  return document.importNode(svg.querySelector("svg")!, true);
}

export function createSettingsIcon(): SVGSVGElement {
  const svg = new DOMParser().parseFromString(settingsSvg, "image/svg+xml");
  return document.importNode(svg.querySelector("svg")!, true);
}

export function createNextIcon(): SVGSVGElement {
  const icon = document.createElementNS(SVG, "svg");
  icon.setAttribute("aria-hidden", "true");
  icon.setAttribute("viewBox", "0 0 24 24");
  const path = document.createElementNS(SVG, "path");
  path.setAttribute("d", "M4 12h15m-6-6 6 6-6 6");
  path.setAttribute("fill", "none");
  path.setAttribute("stroke", "currentColor");
  path.setAttribute("stroke-width", "1.7");
  path.setAttribute("stroke-linecap", "round");
  path.setAttribute("stroke-linejoin", "round");
  icon.append(path);
  return icon;
}
