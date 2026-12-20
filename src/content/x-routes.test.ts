import { describe, expect, it } from "vitest";
import { classifyXRoute } from "./x-routes";

describe("X direct URL policy", () => {
  it.each(["/home", "/home?feed=following#top"])("manages Home at %s", (path) => {
    expect(classifyXRoute("https://x.com" + path)).toBe("home");
  });

  it.each([
    "/explore", "/explore/tabs/trending", "/search?q=a%26b&f=live", "/search-advanced", "/hashtag/cats",
    "/settings", "/settings/account", "/settings/explore", "/settings/privacy_and_safety", "/settings/security/login_verification",
    "/compose/post", "/compose/tweet", "/compose/drafts", "/compose/scheduled", "/compose/post/unsent/drafts", "/compose/post/unsent/scheduled",
    "/compose/tweet/unsent/drafts", "/compose/tweet/unsent/scheduled", "/i/display",
    "/alice", "/Alice_123/", "/alice/with_replies", "/alice/media", "/alice/highlights", "/alice/articles",
    "/alice/likes", "/alice/followers", "/alice/following", "/alice/verified_followers", "/alice/followers_you_follow",
    "/alice/photo", "/alice/header_photo", "/alice/status/123", "/alice/status/123/photo/1",
    "/alice/status/123/video/1", "/alice/status/123/analytics", "/alice/status/123/quotes", "/alice/status/123/retweets",
    "/alice/status/123/likes", "/i/web/status/123", "/i/web/status/123/photo/2"
  ])("keeps the native page at %s", (path) => {
    expect(classifyXRoute("https://x.com" + path)).toBe("native");
  });

  it.each([
    "/", "/home/", "/notifications", "/notifications/mentions", "/messages", "/messages/123", "/chat", "/grok",
    "/jobs", "/premium", "/i/history", "/i/bookmarks", "/i/communities", "/i/lists/123", "/i/connect_people",
    "/unknown/section", "/alice/unrecognized", "/alice/status/not-a-number", "/alice/status/123/unrecognized",
    "/i/flowing", "/settings-unknown", "/%67rok"
  ])("redirects unsupported %s to Home", (path) => {
    expect(classifyXRoute("https://x.com" + path)).toBe("redirect");
  });

  it.each([
    "/i/flow/login", "/i/flow/signup", "/i/flow/consent_flow", "/account/access", "/account/begin_password_reset",
    "/login", "/logout", "/signup", "/sessions", "/oauth/authorize", "/oauth2/authorize?client_id=example"
  ])("leaves authentication at %s alone", (path) => {
    expect(classifyXRoute("https://x.com" + path)).toBe("auth");
  });

  it.each(["x.com", "www.x.com", "mobile.x.com", "twitter.com", "www.twitter.com", "mobile.twitter.com"])("recognizes the app host %s", (host) => {
    expect(classifyXRoute(`https://${host}/messages`)).toBe("redirect");
  });

  it.each(["https://docs.x.com/home", "https://api.x.com/home", "https://example.com/home", "https://x.com.example.com/home", "file:///home", "chrome://extensions", "invalid"])("leaves non-app URL %s alone", (url) => {
    expect(classifyXRoute(url)).toBe("external");
  });
});
