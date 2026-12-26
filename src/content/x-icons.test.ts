// @vitest-environment jsdom
import { beforeEach, expect, it } from "vitest";
import { readXIcon } from "./x-icons";

beforeEach(() => { document.body.innerHTML = ""; });

it("keeps native same-document sprite references when copying action icons", () => {
  document.body.innerHTML = `<svg><symbol id="native-heart"><path d="M2 2h10v10H2z"/></symbol></svg>
    <button><svg viewBox="0 0 24 24"><use href="#native-heart"/></svg></button>`;
  const icon = readXIcon(document.querySelector("button"));
  expect(icon?.querySelector("use")?.getAttribute("href")).toBe("#native-heart");
  expect(icon?.querySelector("use")?.getAttribute("fill")).toBe("currentColor");
  expect(icon?.getAttribute("aria-hidden")).toBe("true");
});

it.each(["https://example.com/icons.svg#heart", "#missing"])("omits unavailable sprite reference %s", (href) => {
  document.body.innerHTML = `<button><svg><use href="${href}"/></svg></button>`;
  expect(readXIcon(document.querySelector("button"))).toBeNull();
});
