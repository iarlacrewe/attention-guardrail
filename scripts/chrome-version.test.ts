import { expect, it } from "vitest";
import { chromeCandidateVersion, chromeVersionName } from "./chrome-version";

it("labels the release independently of the CI build number", () => {
  expect(chromeVersionName("1.4.0")).toBe("v1.4");
  expect(chromeVersionName("1.4.1")).toBe("v1.4.1");
  expect(chromeVersionName("2.0.0")).toBe("v2.0");
});

it("assigns a higher version to each CI candidate before browser validation", () => {
  expect(chromeCandidateVersion("1.3.1", "12")).toBe("1.3.1.12");
  expect(chromeCandidateVersion("1.3.1", "13")).toBe("1.3.1.13");
});

it.each(["0", "65536", "-1", "1.5", "01", "NaN", ""])("rejects invalid build number %s", (build) => {
  expect(() => chromeCandidateVersion("1.3.1", build)).toThrow();
});

it.each(["1.3", "1.3.1.2", "1.03.1", "65536.0.0"])("rejects invalid base version %s", (base) => {
  expect(() => chromeCandidateVersion(base, "1")).toThrow();
});
