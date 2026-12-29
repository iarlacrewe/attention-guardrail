"""Check a candidate ZIP against signed-in X without intercepting its network."""

import argparse
from contextlib import contextmanager
import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess
from tempfile import TemporaryDirectory
import time
from zipfile import ZipFile
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright


HOME = "https://x.com/home"
FOCUSED = "[data-focusdeck-focused='true']"
NAV = "[data-focusdeck-home-nav] [data-guardrail-nav-item]"
DISTRACTIONS = re.compile(
    r"^(College Football|Trending politics|What.s happening|Qué está pasando|Who to follow|"
    r"A quién seguir|Prueba en Grok Bot|Try Grok Bot)$", re.I
)
EXTRA_CHROME = (
    "[data-testid='sidebarColumn'], [data-testid='whoToFollow'], [data-app-frame-nav], "
    "aside:not(main aside, [role='dialog'] aside), [data-slot='xds-dock'], "
    "[data-testid='SideNav_NewTweet_Button'], [data-testid='GrokDrawer'], "
    "[data-testid='DMDrawer'], [aria-label='Timeline: Trending now'], "
    "button[aria-label='Grok'], button[aria-label='Chat'], "
    "[aria-label='Manage timelines'], [aria-label='Administrar cronologías']"
)


def assert_home_contract(page):
    """Assert visible invariants on both a modeled Home and the live site."""
    errors = []
    post = page.locator(FOCUSED).filter(visible=True)
    if post.count() != 1 or not post.first.bounding_box():
        errors.append("expected exactly one visible focused post")
    elif not post.first.evaluate(
        "(el) => { const r = el.getBoundingClientRect(); "
        "return r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth; }"
    ):
        errors.append("the focused post is outside the viewport")
    if not page.locator("[data-testid='tweetTextarea_0'], [data-slot='composer'] [contenteditable], main textarea[aria-multiline='true']").filter(visible=True).count():
        errors.append("the Home composer is missing")
    try:
        expect(page.locator(EXTRA_CHROME).filter(visible=True)).to_have_count(0)
    except AssertionError:
        pass
    extra = page.locator(EXTRA_CHROME).filter(visible=True).evaluate_all(
        "els => els.map(el => el.getAttribute('data-testid') || el.getAttribute('aria-label') || el.tagName)")
    distractions = page.get_by_text(DISTRACTIONS).filter(visible=True).evaluate_all(
        """els => els.filter(el => !el.closest("article[data-testid='tweet'], article[role='article'], [data-href*='/status/']"))
          .map(el => el.textContent || "")""")
    if extra or distractions:
        errors.append("native Home distractions are visible: " + ", ".join(sorted(set(extra + distractions))))
    if (page.get_by_role("searchbox").filter(visible=True).count() or
            page.get_by_role("combobox", name=re.compile(r"search|búsqueda|buscar", re.I)).filter(visible=True).count()):
        errors.append("a native search box is visible on Home")
    tabs = page.locator("[role='tab'], [data-slot='xds-tabs-trigger']").filter(visible=True)
    if tabs.and_(page.locator("[aria-expanded='true']")).count():
        errors.append("Home opened a timeline menu over the composer")
    if [label.strip().lower() for label in tabs.all_inner_texts()] not in (
        ["for you", "following"], ["para ti", "siguiendo"], ["voor jou", "volgend"]
    ):
        errors.append("Home must show only For you and Following")
    icons = page.locator(f":is({NAV}) svg").filter(visible=True)
    boxes = [icon.bounding_box() for icon in icons.all()]
    if len(boxes) != 4 or any(not b or b["width"] <= 0 or b["height"] <= 0 for b in boxes):
        errors.append("Home, Search, Settings and Profile must each show an icon")
    elif any(
        max(b[axis] for b in boxes) - min(b[axis] for b in boxes) > 1 for axis in ("x", "width", "height")
    ):
        errors.append("sidebar icons have inconsistent dimensions or alignment")
    labels = page.locator(f":is({NAV}) > span").filter(visible=True)
    label_boxes = [label.bounding_box() for label in labels.all()]
    if len(label_boxes) != 4 or max(b["x"] for b in label_boxes) - min(b["x"] for b in label_boxes) > 1:
        errors.append("sidebar labels are misaligned")
    elif len(boxes) == 4 and all(boxes) and any(
        abs(icon["y"] + icon["height"] / 2 - label["y"] - label["height"] / 2) > 1
        for icon, label in zip(boxes, label_boxes)
    ):
        errors.append("sidebar icons and labels are not vertically aligned")
    captions = [label.strip().lower() for label in labels.all_inner_texts()]
    if len(captions) != 4 or captions[:3] != ["home", "search", "settings"] or not captions[3] or page.locator(NAV).nth(3).get_attribute("data-guardrail-profile") is None:
        errors.append("sidebar must show Home, Search, Settings and Profile in that order")
    native_text = page.locator("[data-testid='tweetText'], [data-slot='tweet-text'], [data-testid='tweetTextarea_0'], main textarea[aria-multiline='true']").first
    if native_text.count():
        font = native_text.evaluate("el => getComputedStyle(el).fontFamily")
        for selector in ("[data-focusdeck-home-nav]", "[data-guardrail-post-metadata]", "[data-guardrail-usage] dd"):
            if page.locator(selector).first.evaluate("el => getComputedStyle(el).fontFamily") != font:
                errors.append("extension typography differs from native X text")
                break
    action_icons = page.locator("[data-guardrail-action-row] svg").filter(visible=True)
    if action_icons.count() != 5:
        errors.append("each post action must show an icon")
    centers = action_icons.evaluate_all("els => els.map(el => { const r = el.getBoundingClientRect(); return r.x + r.width / 2; })")
    if len(centers) == 5:
        gaps = [b - a for a, b in zip(centers, centers[1:])]
        if max(gaps) - min(gaps) > 1:
            errors.append("post action icons are not evenly spaced")
    assert not errors, "; ".join(errors)


def check_next(page):
    controls = page.get_by_role("group", name="Post actions", exact=True)
    metric = page.locator("[data-guardrail-usage] [data-metric='session']")
    expect(metric).to_have_text(re.compile(r"^[1-9]\d*\s*/"))
    current = int(metric.inner_text().split("/")[0])
    daily = page.locator("[data-guardrail-usage] [data-metric='daily']")
    daily_before = int(daily.inner_text().split("/")[0])
    post = page.locator(FOCUSED)
    before = post.evaluate("(el) => el.getAttribute('data-href') || el.querySelector('a[href*=\"/status/\"]')?.href")
    assert before, "The first post has no identifiable permalink"
    labels = ["Repost", "Bookmark", "Like", "Dislike", "Next"]
    assert controls.get_by_role("button").evaluate_all("els => els.map(el => el.getAttribute('aria-label'))") == labels, "Post actions are in the wrong order"
    for label in labels:
        expect(controls.get_by_role("button", name=label, exact=True)).to_be_in_viewport()
    advance = controls.get_by_role("button", name="Next", exact=True)
    remaining = post.evaluate("""el => {
        const reader = el.closest('[data-guardrail-reader]');
        return reader ? [...reader.querySelectorAll('[data-guardrail-companion]')]
          .filter(other => el.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING)
          .map(other => other.getAttribute('data-focusdeck-id')) : [];
    }""")
    for identity in remaining:
        advance.click()
        expect(post).to_have_attribute("data-focusdeck-id", identity)
        expect(post).to_be_in_viewport()
        expect(metric).to_have_text(re.compile(rf"^{current}\s*/"))
        expect(daily).to_have_text(re.compile(rf"^{daily_before}\s*/"))
    advance.click()
    expect(metric).to_have_text(re.compile(rf"^{current + 1}\s*/"))
    expect(daily).to_have_text(re.compile(rf"^{daily_before + 1}\s*/"))
    after = post.evaluate("(el) => el.getAttribute('data-href') || el.querySelector('a[href*=\"/status/\"]')?.href")
    assert after and after != before, "Next did not advance to a different post"
    page.wait_for_timeout(500)
    expect(metric).to_have_text(re.compile(rf"^{current + 1}\s*/"))
    expect(daily).to_have_text(re.compile(rf"^{daily_before + 1}\s*/"))


def assert_sidebar_contract(page):
    nav = page.locator("[data-focusdeck-home-nav]")
    links = nav.get_by_role("link")
    expect(links).to_have_count(4)
    labels = links.evaluate_all("els => els.map(el => el.getAttribute('aria-label'))")
    assert labels[:3] == ["Home", "Search", "Settings"] and labels[3] and links.nth(3).get_attribute("data-guardrail-profile") is not None, "The sidebar changed between X routes"
    native_profile = page.locator("a[data-testid='AppTabBar_Profile_Link'], a[data-slot='profile-link']").first
    if native_profile.count():
        expect(links.nth(3)).to_have_attribute("href", native_profile.evaluate("el => el.href"))
        expect(links.nth(3)).to_have_attribute("aria-label", native_profile.evaluate("el => el.getAttribute('aria-label') || el.textContent?.trim() || 'Profile'"))
    for name, href in [("Home", "/home"), ("Search", "/explore"), ("Settings", "/settings")]:
        expect(nav.get_by_role("link", name=name, exact=True)).to_have_attribute("href", href)
    for link in links.all():
        expect(link).to_be_in_viewport(ratio=1)
        expect(link.locator("svg")).to_be_visible()
        assert link.evaluate("el => { const r = el.getBoundingClientRect(); const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !!hit && el.contains(hit); }"), "A native overlay blocks the sidebar"
    expect(nav.locator("input")).to_have_count(0)
    for native in page.locator("[role='banner'], [data-app-frame-nav], aside:not(main aside, [role='dialog'] aside), [data-slot='xds-dock'], [data-testid='sidebarColumn'], [data-testid='GrokDrawer'], [data-testid='DMDrawer']").all():
        expect(native).to_be_hidden()


def read_daily_counter(page):
    workers = getattr(page.context, "service_workers", [])
    target = next((worker for worker in workers if worker.url.startswith("chrome-extension://") and worker.url.endswith("/background.js")), page)
    return target.evaluate("async () => { const data = await chrome.storage.local.get('focusdeck:daily-usage'); return data['focusdeck:daily-usage'].global.postsViewed; }")


def check_native_routes(page, output, known_posts=None):
    daily = page.locator("[data-metric='daily']").inner_text()
    session = page.locator("[data-metric='session']").inner_text()
    profile = page.locator("[data-guardrail-profile]").get_attribute("href")
    detail = page.locator(FOCUSED).evaluate(
        "el => el.getAttribute('data-href') || el.querySelector('a[href*=\"/status/\"]')?.href")
    assert profile and detail, "Profile and post links must be available for the route check"
    media_links = page.locator("main a[href*='/status/'][href*='/photo/'], main a[href*='/status/'][href*='/video/']").evaluate_all("els => els.map(el => el.href)")
    seen_home = set(known_posts or [])
    seen_home.add(page.locator(FOCUSED).get_attribute("data-focusdeck-id"))
    results = []

    def return_home(destination=None):
        nonlocal daily, session
        before_daily = int(daily.split("/")[0])
        before_session = int(session.split("/")[0])
        page.set_viewport_size({"width": 1440, "height": 900})
        if destination:
            page.goto(destination)
        else:
            page.locator("[data-focusdeck-home-nav]").get_by_role("link", name="Home", exact=True).click()
        expect(page).to_have_url(HOME)
        expect(page.locator(FOCUSED)).to_be_visible()
        page.wait_for_timeout(500)
        current_daily = page.locator("[data-metric='daily']").inner_text()
        current_session = page.locator("[data-metric='session']").inner_text()
        charged = int(current_daily.split("/")[0]) - before_daily
        assert charged in (0, 1) and int(current_session.split("/")[0]) - before_session == charged, "Home return charged inconsistent counters"
        identity = page.locator(FOCUSED).get_attribute("data-focusdeck-id")
        assert identity and (charged == 0 or identity not in seen_home), "Home return counted a previously viewed post again"
        seen_home.add(identity)
        daily, session = current_daily, current_session
        page.wait_for_timeout(500)
        expect(page.locator("[data-metric='daily']")).to_have_text(daily)
        expect(page.locator("[data-metric='session']")).to_have_text(session)
        assert_home_contract(page)
        results.append({"route": "home-return", "new_post_charged": charged})

    routes = [("explore", "/explore"), ("explore-settings", "/settings/explore"),
              ("account-settings", "/settings/account"), ("profile", profile),
              ("detail", detail), ("search", "/search?q=technology&src=typed_query"),
              ("advanced-search", "/search-advanced"), ("profile-photo", profile.rstrip("/") + "/photo"),
              ("compose", "/compose/post"), ("display", "/i/display")]
    if media_links:
        routes.append(("post-media", media_links[0]))
    for name, url in routes:
        page.set_viewport_size({"width": 1440, "height": 900})
        page.goto(url if url.startswith("https://") else "https://x.com" + url)
        expect(page.locator("main")).to_be_visible()
        assert_sidebar_contract(page)
        expect(page.locator(FOCUSED)).to_have_count(0)
        expect(page.get_by_role("group", name="Post actions", exact=True)).to_have_count(0)
        settings_route = urlparse(page.url).path.startswith("/settings")
        if settings_route:
            expect(page.locator("[data-guardrail-usage]")).to_have_count(0)
        else:
            expect(page.locator("[data-metric='daily']")).to_have_text(daily)
        assert read_daily_counter(page) == int(daily.split("/")[0]), "A native route changed the worker's daily counter"
        if name == "explore":
            search = page.get_by_role("searchbox").or_(page.get_by_role("combobox", name=re.compile(r"search|buscar|búsqueda|zoek", re.I)))
            expect(search.filter(visible=True).first).to_be_visible()
        for size, width, height in [("desktop", 1440, 900), ("compact", 900, 660)]:
            page.set_viewport_size({"width": width, "height": height})
            assert_sidebar_contract(page)
            if name in ("profile-photo", "post-media", "advanced-search", "compose", "display"):
                expect(page.locator("[data-guardrail-usage]")).to_be_hidden()
            if name in ("profile-photo", "post-media"):
                viewer = page.locator("[role='dialog']:not(:has([role='dialog']))").filter(visible=True).last.bounding_box()
                nav = page.locator("[data-focusdeck-home-nav]").bounding_box()
                assert viewer and nav and viewer["x"] >= nav["x"] + nav["width"], "The media viewer overlaps the sidebar"
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), name + " overflows horizontally"
            page.screenshot(path=output / (name + "-" + size + ".png"), animations="disabled")
        results.append({"route": name, "native_page_count_unchanged": True})
        if name == "explore-settings":
            return_home()
    return_home("https://x.com/messages?guardrail=smoke")
    results.append({"route": "unsupported-direct-url", "redirected_home": True})
    page.screenshot(path=output / "home-return.png", animations="disabled")
    (output / "routes.json").write_text(json.dumps(results, indent=2))


@contextmanager
def candidate_browser(playwright, profile, extension, output, manual_login):
    flags = [f"--disable-extensions-except={extension}", f"--load-extension={extension}"]
    if not manual_login:
        context = playwright.chromium.launch_persistent_context(
            profile, channel="chromium", headless=False, viewport={"width": 1440, "height": 900},
            ignore_default_args=["--disable-extensions", "--use-mock-keychain", "--password-store=basic"], args=flags,
        )
        try:
            yield context
        finally:
            context.close()
        return
    port_file = profile / "DevToolsActivePort"
    port_file.unlink(missing_ok=True)
    with (output / "browser.log").open("w") as log:
        process = subprocess.Popen([
            playwright.chromium.executable_path, f"--user-data-dir={profile}", "--remote-debugging-port=0",
            "--no-first-run", "--no-default-browser-check", *flags, HOME,
        ], stdout=log, stderr=log)
        try:
            deadline = time.monotonic() + 20
            while not port_file.exists() and process.poll() is None and time.monotonic() < deadline:
                time.sleep(.1)
            assert process.poll() is None and port_file.exists(), "Manual Chrome did not start; see browser.log"
            input("Sign in to X, open For you, then press Enter here. ")
            port = int(port_file.read_text().splitlines()[0])
            browser = playwright.chromium.connect_over_cdp(f"http://127.0.0.1:{port}")
            context = browser.contexts[0]
            try:
                yield context
            finally:
                context.close()
                browser.close()
        finally:
            if process.poll() is None:
                process.terminate()
                process.wait(timeout=15)


def install_candidate(profile, candidate):
    extension = profile / "guardrail-candidate"
    with ZipFile(candidate) as archive:
        manifest = json.loads(archive.read("manifest.json"))
        if manifest.get("name") != "Aire" or manifest.get("manifest_version") != 3:
            raise ValueError("Expected an Aire MV3 candidate")
        if extension.exists():
            previous = json.loads((extension / "manifest.json").read_text())
            if previous.get("name") not in ("Aire", "Attention Guardrail") or previous.get("manifest_version") != 3:
                raise ValueError("Refusing to replace an unrelated extension")
            shutil.rmtree(extension)
        archive.extractall(extension)
    return extension


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("zip", type=Path, help="The inner extension ZIP from the GitHub candidate artifact")
    parser.add_argument("--run-id", required=True, type=int, help="The GitHub candidate workflow run ID")
    parser.add_argument("--output", required=True, type=Path, help="A fresh private directory for screenshots and receipt")
    parser.add_argument("--profile", type=Path, help="Dedicated local test profile to retain the X login")
    parser.add_argument("--non-interactive", action="store_true", help="Use an already signed-in test profile")
    parser.add_argument("--manual-login", action="store_true", help="Sign in manually before Playwright attaches to Chrome")
    args = parser.parse_args()
    if args.non_interactive and not args.profile:
        parser.error("--non-interactive requires a dedicated --profile")
    if args.manual_login and (not args.profile or args.non_interactive):
        parser.error("--manual-login requires --profile and cannot use --non-interactive")
    args.output.mkdir(mode=0o700, parents=True, exist_ok=False)
    digest = hashlib.sha256(args.zip.read_bytes()).hexdigest()
    with TemporaryDirectory(prefix="attention-guardrail-live-") as temp:
        root = Path(temp)
        profile = args.profile.resolve() if args.profile else root / "profile"
        profile.mkdir(mode=0o700, parents=True, exist_ok=True)
        lock = profile / "SingletonLock"
        if lock.exists() or lock.is_symlink():
            parser.error("Close the dedicated Chrome profile before running the smoke test")
        extension = install_candidate(profile, args.zip)
        with sync_playwright() as playwright:
            with candidate_browser(playwright, profile, extension, args.output, args.manual_login) as context:
                page = context.pages[0]
                page.set_viewport_size({"width": 1440, "height": 900})
                page.set_default_timeout(15000)
                console = []
                page.on("console", lambda message: console.append({"type": message.type, "text": message.text}))
                page.on("pageerror", lambda error: console.append({"type": "pageerror", "text": str(error)}))
                if not args.manual_login:
                    page.goto(HOME)
                if not args.non_interactive and not args.manual_login:
                    input("Sign in to X in the opened browser, open For you, then press Enter here. ")
                try:
                    home_posts = run_home_check(page, args.output)
                    check_native_routes(page, args.output, home_posts)
                except Exception:
                    page.screenshot(path=args.output / "failure.png")
                    (args.output / "failure.html").write_text(page.content())
                    raise
                finally:
                    (args.output / "console.json").write_text(json.dumps(console))
    receipt = {"candidate_run": args.run_id, "sha256": digest, "check": "signed-in-x-home-v1", "result": "passed"}
    (args.output / "receipt.json").write_text(json.dumps(receipt) + "\n")
    print(json.dumps(receipt))


def run_home_check(page, output):
    expect(page).to_have_url(re.compile(r"^https://x\.com/home(?:[?#].*)?$"))
    prompt = page.locator("#focusdeck-overlay-host").get_by_role("button", name=re.compile(r"^Start \d+-post session$"))
    expect(page.locator(FOCUSED).or_(prompt).filter(visible=True).first).to_be_visible(timeout=15000)
    if prompt.is_visible():
        prompt.click()
    expect(page.locator(FOCUSED)).to_be_visible(timeout=15000)
    assert_home_contract(page)
    page.screenshot(path=output / "first-post.png")
    start_scroll = page.evaluate("window.scrollY")
    identity = page.locator(FOCUSED).get_attribute("data-focusdeck-id")
    session = page.locator("[data-metric='session']").inner_text()
    daily = page.locator("[data-metric='daily']").inner_text()
    page.mouse.move(20, 500)
    page.mouse.wheel(0, 550)
    page.wait_for_timeout(500)
    expect(page.locator(FOCUSED)).to_be_in_viewport()
    assert page.evaluate("window.scrollY") == start_scroll, "Home page scrolled outside the reader"
    expect(page.locator(FOCUSED)).to_have_attribute("data-focusdeck-id", identity)
    expect(page.locator("[data-metric='session']")).to_have_text(session)
    expect(page.locator("[data-metric='daily']")).to_have_text(daily)
    check_next(page)
    assert_home_contract(page)
    page.screenshot(path=output / "next-post.png")
    return {identity, page.locator(FOCUSED).get_attribute("data-focusdeck-id")}


if __name__ == "__main__":
    main()
