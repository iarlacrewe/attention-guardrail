export const BLOCKED_PAGE_PATH = "blocked/blocked.html";

export function normalizeDomain(input: string): string | null {
  const value = input.trim();
  if (!value || /[\s\\]/.test(value)) return null;
  try {
    const url = new URL(value.includes("://") ? value : `https://${value}`);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return null;
    const domain = url.hostname.replace(/\.$/, "");
    const labels = domain.split(".");
    return domain.length <= 253 && labels.length >= 2 && /[a-z]/.test(labels.at(-1)!) &&
      labels.every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) ? domain : null;
  } catch {
    return null;
  }
}

export function domainOrigin(domain: string): string {
  return `*://*.${domain}/*`;
}
