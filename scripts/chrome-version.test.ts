import { expect, it } from "vitest";
import { chromeCandidateVersion } from "./chrome-version";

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
