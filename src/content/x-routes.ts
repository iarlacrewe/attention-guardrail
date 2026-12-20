export type XRoute = "home" | "native" | "auth" | "redirect" | "external";

const APP_HOSTS = new Set(["x.com", "www.x.com", "mobile.x.com", "twitter.com", "www.twitter.com", "mobile.twitter.com"]);
const AUTH_ROOTS = ["/i/flow", "/account", "/login", "/logout", "/signup", "/sessions", "/oauth", "/oauth2"];
const RESERVED_HANDLES = new Set([
  "home", "explore", "search", "settings", "notifications", "messages", "chat", "grok", "jobs", "premium",
  "compose", "i", "account", "login", "logout", "signup", "sessions", "oauth", "oauth2", "intent",
  "about", "download", "tos", "privacy", "help", "share"
]);
const PROFILE_PAGES = new Set([
  "with_replies", "media", "highlights", "articles", "likes", "following", "followers", "verified_followers",
  "followers_you_follow", "photo", "header_photo"
]);
const STATUS_PATH = /^status\/\d+(?:\/(?:photo\/\d+|video\/\d+|analytics|quotes|retweets|likes))?$/;

export function classifyXRoute(url: string): XRoute {
  let parsed: URL;
  try { parsed = new URL(url); } catch { return "external"; }
  if (!/^https?:$/.test(parsed.protocol) || !APP_HOSTS.has(parsed.hostname)) return "external";
  const path = parsed.pathname;
  if (AUTH_ROOTS.some((root) => path === root || path.startsWith(root + "/"))) return "auth";
  if (path === "/home") return "home";
  if (/^\/(?:explore(?:\/tabs\/[\w-]+)?|search|search-advanced)\/?$/.test(path) ||
      path === "/settings" || path.startsWith("/settings/") || /^\/hashtag\/[^/]+\/?$/.test(path) ||
      /^\/compose\/(?:(?:post|tweet)(?:\/unsent\/(?:drafts|scheduled))?|drafts|scheduled)\/?$/.test(path) || path === "/i/display") return "native";
  if (path.startsWith("/i/web/") && STATUS_PATH.test(path.slice("/i/web/".length))) return "native";
  const [handle, ...parts] = path.slice(1).replace(/\/$/, "").split("/");
  if (/^[a-z\d_]{1,15}$/i.test(handle) && !RESERVED_HANDLES.has(handle.toLowerCase()) &&
      (!parts.length || (parts.length === 1 && PROFILE_PAGES.has(parts[0])) || STATUS_PATH.test(parts.join("/")))) return "native";
  return "redirect";
}
