import type { DeclarativeNetRequest } from "webextension-polyfill";
import { browserApi } from "@/shared/browser-polyfill";
import { BLOCKED_PAGE_PATH, domainOrigin, normalizeDomain } from "@/shared/domains";

export interface BlockedSite {
  domain: string;
  hasAccess: boolean;
}

export function blockRule(id: number, domain: string, blockedPage: string): DeclarativeNetRequest.Rule {
  const redirect = blockPageUrl(blockedPage, domain);

  return {
    id,
    priority: domain.split(".").length,
    condition: { urlFilter: "|http", requestDomains: [domain], resourceTypes: ["main_frame"] },
    action: { type: "redirect", redirect: { url: redirect } }
  };
}

function blockPageUrl(blockedPage: string, domain: string): string {
  const redirect = new URL(blockedPage);
  redirect.searchParams.set("domain", domain);
  return redirect.href;
}

export function matchBlockedDomain(url: string, rules: { domain: string }[]): string | undefined {
  let address: URL;
  try {
    address = new URL(url);
  } catch {
    return undefined;
  }
  if (address.protocol !== "https:" && address.protocol !== "http:") return undefined;
  const host = address.hostname.replace(/\.$/, "");
  let matched: string | undefined;
  for (const { domain } of rules) {
    if ((!matched || domain.length > matched.length) && (host === domain || host.endsWith(`.${domain}`))) matched = domain;
  }
  return matched;
}

async function blockRules(): Promise<{ id: number; domain: string }[]> {
  const url = browserApi.runtime.getURL(BLOCKED_PAGE_PATH);
  const rules = await browserApi.declarativeNetRequest.getDynamicRules();
  return rules.flatMap((rule) => {
    const domain = rule.condition.requestDomains?.[0];
    if (!domain || !rule.action.redirect?.url?.startsWith(`${url}?`)) return [];
    return [{ id: rule.id, domain }];
  });
}

export async function listBlockedSites(): Promise<BlockedSite[]> {
  const rules = await blockRules();
  return Promise.all(rules.sort((a, b) => a.domain.localeCompare(b.domain)).map(async ({ domain }) => ({
    domain,
    hasAccess: await browserApi.permissions.contains({ origins: [domainOrigin(domain)] })
  })));
}

export async function changeBlockedSite(raw: string, operation: "add" | "remove"): Promise<BlockedSite[]> {
  const domain = typeof raw === "string" ? normalizeDomain(raw) : null;
  if (!domain || domain !== raw) throw new Error("Enter a valid domain.");

  const rules = await blockRules();
  const existing = rules.find((rule) => rule.domain === domain);
  if (operation === "add") {
    if (!await browserApi.permissions.contains({ origins: [domainOrigin(domain)] })) {
      throw new Error(`Allow access to ${domain} in Chrome to block it.`);
    }
    if (!existing) {
      const allRules = await browserApi.declarativeNetRequest.getDynamicRules();
      const id = allRules.reduce((highest, rule) => Math.max(highest, rule.id), 0) + 1;
      await browserApi.declarativeNetRequest.updateDynamicRules({
        addRules: [blockRule(id, domain, browserApi.runtime.getURL(BLOCKED_PAGE_PATH))]
      });
    }
  } else if (existing) {
    await browserApi.declarativeNetRequest.updateDynamicRules({ removeRuleIds: [existing.id] });
    const remaining = rules.filter((rule) => rule !== existing);
    const granted = await browserApi.permissions.getAll();
    const obsolete = (granted.origins ?? []).filter((origin) => {
      const host = /^\*:\/\/\*\.([a-z0-9.-]+)\/\*$/i.exec(origin)?.[1];
      if (!host || host === "x.com" || host === "twitter.com") return false;
      const affectedByRemoval = host === domain || domain.endsWith(`.${host}`);
      return affectedByRemoval && !remaining.some((rule) => rule.domain === host || rule.domain.endsWith(`.${host}`));
    });
    if (obsolete.length) await browserApi.permissions.remove({ origins: obsolete }).catch(() => false);
  }

  return listBlockedSites();
}

// Also cover navigations supplied by a page service worker, which can bypass network rules.
export async function enforceTabBlock(tabId: number, url: string): Promise<void> {
  const domain = matchBlockedDomain(url, await blockRules());
  if (!domain || !await browserApi.permissions.contains({ origins: [domainOrigin(domain)] })) return;
  const tab = await browserApi.tabs.get(tabId);
  if ((tab.pendingUrl ?? tab.url) !== url) return;
  await browserApi.tabs.update(tabId, { url: blockPageUrl(browserApi.runtime.getURL(BLOCKED_PAGE_PATH), domain) });
}
