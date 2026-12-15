import { describe, expect, it, vi } from "vitest";
import type { DeclarativeNetRequest } from "webextension-polyfill";
import { normalizeDomain } from "@/shared/domains";
import { blockRule, changeBlockedSite, listBlockedSites, matchBlockedDomain } from "./block-list";

const mocks = vi.hoisted(() => {
  const rules: DeclarativeNetRequest.Rule[] = [];
  return {
    rules,
    contains: vi.fn(async () => true),
    getAll: vi.fn(async () => ({ origins: ["*://*.reddit.com/*", "*://*.x.com/*"] })),
    remove: vi.fn(async () => true),
    getDynamicRules: vi.fn(async () => [...rules]),
    updateDynamicRules: vi.fn(async (updates: { removeRuleIds?: number[]; addRules?: DeclarativeNetRequest.Rule[] }) => {
      for (const id of updates.removeRuleIds ?? []) {
        const index = rules.findIndex((rule) => rule.id === id);
        if (index >= 0) rules.splice(index, 1);
      }
      rules.push(...updates.addRules ?? []);
    })
  };
});

vi.mock("@/shared/browser-polyfill", () => ({
  browserApi: {
    runtime: { getURL: (path: string) => `chrome-extension://extension-id/${path}` },
    permissions: { contains: mocks.contains, getAll: mocks.getAll, remove: mocks.remove },
    declarativeNetRequest: {
      getDynamicRules: mocks.getDynamicRules,
      updateDynamicRules: mocks.updateDynamicRules
    }
  }
}));

describe("selected website boundaries", () => {
  it("normalizes websites without carrying their paths or credentials into settings", () => {
    expect(normalizeDomain("https://www.Reddit.com/r/test?key=secret")).toBe("www.reddit.com");
    expect(normalizeDomain("example.com.")).toBe("example.com");
    expect(normalizeDomain("https://blocked.com@unrelated.com/")).toBeNull();
    expect(normalizeDomain("chrome://settings")).toBeNull();
    expect(normalizeDomain("*.com")).toBeNull();
  });

  it("matches only selected domains and subdomains", () => {
    const rules = [{ id: 1, domain: "reddit.com" }, { id: 2, domain: "old.reddit.com" }];
    expect(matchBlockedDomain("https://old.reddit.com/thread?token=private", rules)).toBe("old.reddit.com");
    expect(matchBlockedDomain("https://www.reddit.com", rules)).toBe("reddit.com");
    expect(matchBlockedDomain("https://unrelatedreddit.com", rules)).toBeUndefined();
    expect(matchBlockedDomain("https://reddit.com.example.org", rules)).toBeUndefined();
  });

  it("builds only a top-level redirect with the domain as its payload", () => {
    const rule = blockRule(1, "reddit.com", "chrome-extension://extension-id/blocked/blocked.html");
    expect(rule.condition).toMatchObject({ requestDomains: ["reddit.com"], resourceTypes: ["main_frame"] });
    expect(rule.action).toEqual({
      type: "redirect", redirect: { url: "chrome-extension://extension-id/blocked/blocked.html?domain=reddit.com" }
    });
  });

  it("adds a granted domain once and releases access on removal", async () => {
    await expect(changeBlockedSite("reddit.com", "add")).resolves.toEqual([{ domain: "reddit.com", hasAccess: true }]);
    await changeBlockedSite("reddit.com", "add");
    expect(mocks.rules).toHaveLength(1);
    await expect(changeBlockedSite("reddit.com", "remove")).resolves.toEqual([]);
    expect(mocks.remove).toHaveBeenCalledWith({ origins: ["*://*.reddit.com/*"] });
  });

  it("rejects a site with missing permission and reports revoked access", async () => {
    mocks.contains.mockResolvedValueOnce(false);
    await expect(changeBlockedSite("reddit.com", "add")).rejects.toThrow("Allow access");
    await changeBlockedSite("reddit.com", "add");
    mocks.contains.mockResolvedValueOnce(false);
    await expect(listBlockedSites()).resolves.toEqual([{ domain: "reddit.com", hasAccess: false }]);
    await changeBlockedSite("reddit.com", "remove");
  });
});
