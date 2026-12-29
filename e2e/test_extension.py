"""Load the shipped Manifest V3 build in Chrome and exercise it on a local X fixture."""

from datetime import datetime
import json
import os
from pathlib import Path
import re
from shutil import copytree
from tempfile import TemporaryDirectory
import unittest
from urllib.parse import parse_qs, urlparse

from playwright.sync_api import expect, sync_playwright
from live_x_smoke import assert_home_contract, check_next, check_native_routes, run_home_check


ROOT = Path(__file__).resolve().parents[1]
EXTENSION = ROOT / "dist" / "chrome"
FEED = "https://x.com/home"
FIXTURE = Path(__file__).with_name("feed.html")
FIREFOX_FIXTURE = os.environ.get("FEED_BROWSER") == "firefox-fixture"
NATIVE_ROUTES = {"/home", "/search", "/founder", "/someone", "/someone/status/101", "/i/web/status/101", "/settings", "/settings/account", "/settings/privacy_and_safety", "/settings/notifications", "/settings/explore", "/settings/display", "/explore", "/someone/media", "/someone/followers", "/someone/status/101/analytics"}
DIRECT_NATIVE_ROUTES = {"/search-advanced", "/hashtag/test", "/explore/tabs/trending", "/compose/post", "/compose/drafts", "/i/display",
                        "/someone/with_replies", "/someone/following", "/someone/photo", "/someone/header_photo", "/founder/photo", "/compose/post/unsent/drafts"}
REDIRECT_ROUTES = {"/", "/home/", "/notifications", "/notifications/mentions", "/messages", "/grok", "/i/history", "/i/bookmarks",
                   "/i/lists/123", "/i/communities", "/unknown/section", "/someone/unknown", "/someone/status/101/unknown"}
AUTH_ROUTES = {"/i/flow/login", "/account/access", "/oauth/authorize"}
STATUS_FIXTURE = r"/(?:founder|someone|i/web)/status/\d+(?:/(?:photo/\d+|video/\d+|analytics|quotes|retweets|likes))?"



class ExtensionTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if not (EXTENSION / "manifest.json").is_file():
            raise RuntimeError("Run npm run build:chrome before the browser tests")
        cls.playwright = sync_playwright().start()
        cls.addClassCleanup(cls.playwright.stop)

    def setUp(self):
        if FIREFOX_FIXTURE:
            browser = self.playwright.firefox.launch()
            self.addCleanup(browser.close)
            self.context = browser.new_context(viewport={"width": 1280, "height": 800})
            self.context.add_init_script(path=Path(__file__).with_name("extension-api-fixture.js"))
            self.extension_url = "https://x.com/__extension__"
            self.context.route("**/*", self._route_firefox_fixture)
            self.page = self.context.new_page()
            self.overlay = self.page.locator("#focusdeck-overlay-host")
            return

        profile = TemporaryDirectory(prefix="attention-guardrail-e2e-")
        self.addCleanup(profile.cleanup)
        extension = EXTENSION
        ignore_args = ["--disable-extensions"]
        extra_args = []
        if self._testMethodName.startswith("test_screen_time_"):
            # Route audio to a virtual output so Chrome still reports which tab is audible.
            ignore_args.append("--mute-audio")
            extra_args.append("--disable-audio-output")
            # Headless Chrome reports the host machine's idle state, independent of Playwright input.
            fixture = TemporaryDirectory(prefix="attention-guardrail-idle-")
            self.addCleanup(fixture.cleanup)
            extension = Path(fixture.name) / "extension"
            copytree(EXTENSION, extension)
            (extension / "idle.js").write_text("""
              globalThis.testIdleState = "active";
              chrome.idle.queryState = async (_, callback) => {
                callback?.(globalThis.testIdleState);
                return globalThis.testIdleState;
              };
            """)
            background = extension / "background.js"
            background.write_text('import "./idle.js";\n' + background.read_text())
        self.context = self.playwright.chromium.launch_persistent_context(
            profile.name,
            channel="chromium",
            executable_path=os.environ.get("CHROME_EXECUTABLE") or None,
            headless=True,
            viewport={"width": 1280, "height": 800},
            ignore_default_args=ignore_args,
            args=[*extra_args, f"--disable-extensions-except={extension}", f"--load-extension={extension}"],
        )
        self.addCleanup(self.context.close)
        # Intercept network traffic without blocking the extension's own assets.
        self.context.route(re.compile(r"^https?://"), self._route_fixture)
        worker = (self.context.service_workers or [self.context.wait_for_event("serviceworker")])[0]
        self.worker = worker
        self.extension_url = worker.url.rsplit("/", 1)[0]
        self.page = self.context.pages[0]
        self.page.set_default_timeout(6500)
        self.overlay = self.page.locator("#focusdeck-overlay-host")

    @staticmethod
    def _route_fixture(route):
        url = urlparse(route.request.url)
        if url.netloc == "x.com" and (url.path in NATIVE_ROUTES | DIRECT_NATIVE_ROUTES | REDIRECT_ROUTES | AUTH_ROUTES or re.fullmatch(STATUS_FIXTURE, url.path)):
            route.fulfill(path=FIXTURE, content_type="text/html")
        else:
            route.abort()

    def _route_firefox_fixture(self, route):
        url = urlparse(route.request.url)
        if url.netloc != "x.com":
            route.abort()
            return
        base = self.extension_url
        if (url.path in NATIVE_ROUTES | DIRECT_NATIVE_ROUTES | REDIRECT_ROUTES | AUTH_ROUTES or re.fullmatch(STATUS_FIXTURE, url.path)):
            html = FIXTURE.read_text() + f'''
<script type="module">
  import "{base}/background.js";
  await import("{base}/content.js");
</script>'''
            route.fulfill(body=html, content_type="text/html")
            return
        path = EXTENSION / url.path.removeprefix("/__extension__/")
        if not path.is_relative_to(EXTENSION) or not path.is_file():
            route.abort()
        elif path.name == "settings.html":
            html = re.sub(r'<script type="module"[^>]*src="[^>]*></script>', "", path.read_text())
            html = html.replace('href="/assets/', f'href="{base}/assets/')
            html += f'''
<script type="module">
  import "{base}/background.js";
  await import("{base}/settings.js");
</script>'''
            route.fulfill(body=html, content_type="text/html")
        else:
            route.fulfill(path=path, content_type="application/javascript" if path.suffix == ".js" else None)

    def start(self, query="", post_count=10):
        self.page.goto(FEED + query)
        expect(self.page.locator("#post-101")).to_be_hidden()
        self.overlay.get_by_role("button", name=f"Start {post_count}-post session").click()
        self.focused(101)

    def focused(self, id):
        expect(self.page.locator("[data-focusdeck-focused='true']")).to_have_id(f"post-{id}")
        expect(self.page.locator(f"#post-{id}")).to_be_visible()

    def test_current_home_link_does_not_open_the_selected_timeline_menu(self):
        self.start("?spanish&dark&timelineMenu")
        tab = self.page.get_by_role("tab", name="Para ti")
        expect(tab).to_have_attribute("aria-expanded", "false")
        assert_home_contract(self.page)
        tab.click()
        with self.assertRaisesRegex(AssertionError, "timeline menu"):
            assert_home_contract(self.page)

    def test_release_smoke_rejects_the_blank_feed_and_leaked_home_chrome(self):
        self.start("?spanish&dark")
        assert_home_contract(self.page)
        check_next(self.page)
        assert_home_contract(self.page)

        with self.assertRaisesRegex(AssertionError, "exactly one visible focused post"):
            self.page.locator("#post-102").evaluate("(el) => el.style.setProperty('display', 'none', 'important')")
            assert_home_contract(self.page)
        self.page.locator("#post-102").evaluate("(el) => el.style.removeProperty('display')")

        with self.assertRaisesRegex(AssertionError, "native Home distractions"):
            self.page.locator("aside[data-testid='sidebarColumn']").evaluate(
                "(el) => el.style.setProperty('display', 'block', 'important')")
            assert_home_contract(self.page)
        self.page.locator("aside[data-testid='sidebarColumn']").evaluate("(el) => el.style.removeProperty('display')")

        nav = self.page.locator("[data-focusdeck-home-nav]")
        with self.assertRaisesRegex(AssertionError, "typography differs"):
            nav.evaluate("el => el.style.fontFamily = 'serif'")
            assert_home_contract(self.page)
        nav.evaluate("el => el.style.removeProperty('font-family')")
        action = self.page.locator("[data-guardrail-action-row] button").first
        with self.assertRaisesRegex(AssertionError, "not evenly spaced"):
            action.evaluate("el => el.style.transform = 'translateX(20px)'")
            assert_home_contract(self.page)
        action.evaluate("el => el.style.removeProperty('transform')")

        settings = self.page.locator("[data-focusdeck-home-nav] a[href='/settings'] svg")
        with self.assertRaisesRegex(AssertionError, "inconsistent dimensions"):
            settings.evaluate("(el) => el.style.setProperty('width', '7px', 'important')")
            assert_home_contract(self.page)
        with self.assertRaisesRegex(AssertionError, "must each show an icon"):
            settings.evaluate("(el) => el.style.setProperty('display', 'none', 'important')")
            assert_home_contract(self.page)

    def test_dutch_home_and_localized_profile_link_pass_the_release_check(self):
        self.start("?dutch&dark&liveLegacy")
        assert_home_contract(self.page)
        with TemporaryDirectory(prefix="guardrail-dutch-smoke-") as output:
            check_native_routes(self.page, Path(output))
        expect(self.page.locator("[data-metric=daily]")).to_have_text("1 / 20")
        self.assertEqual(self.audit(), [])

    def test_rebuilt_home_recognizes_pinned_tabs_and_hides_native_shell_without_testids(self):
        self.start("?rebuilt&spanish&dark")
        expect(self.page.locator("[data-metric=daily]")).to_have_text("1 / 20")
        expect(self.page.locator("main textarea[aria-multiline=true]")).to_be_visible()
        for selector in ["#native-logo", "#native-account"]:
            expect(self.page.locator(selector)).to_be_hidden()
        expect(self.page.locator("#rebuilt-right-rail")).to_be_hidden()
        expect(self.page.locator("[data-slot=xds-dock]")).to_be_hidden()
        expect(self.page.get_by_role("tab").filter(visible=True)).to_have_count(2)
        expect(self.page.locator("[data-guardrail-action-row] svg use")).to_have_count(3)
        check_next(self.page)
        self.focused(102)
        expect(self.page.locator("[data-metric=daily]")).to_have_text("2 / 20")
        self.assertEqual(self.audit(), [])

    def test_rebuilt_settings_modal_keeps_navigation_accessible_and_unobscured(self):
        for width in [1440, 900, 760]:
            with self.subTest(width=width):
                self.page.set_viewport_size({"width": width, "height": 900})
                self.page.goto("https://x.com/settings/explore?rebuilt")
                expect(self.page.locator("[data-slot=xds-modal-surface]")).to_be_visible()
                self.page.wait_for_timeout(100)
                self.assert_simple_navigation()
                dialog = self.page.locator("[data-slot=xds-modal-surface]").bounding_box()
                nav = self.page.locator("[data-focusdeck-home-nav]").bounding_box()
                self.assertGreaterEqual(dialog["x"] if width > 860 else dialog["y"], nav["x"] + nav["width"] if width > 860 else nav["y"] + nav["height"])
                self.page.get_by_role("link", name="Home", exact=True).click()
                expect(self.page).to_have_url(FEED)
                expect(self.page.locator("[data-metric=daily]")).to_have_text("0 / 20")

    def test_release_check_accepts_native_display_redirect_without_charging_settings(self):
        self.start("?spanish&dark&liveLegacy")
        self.page.evaluate("sessionStorage.setItem('displaySettingsAlias', 'true')")
        with TemporaryDirectory(prefix="guardrail-settings-alias-") as output:
            check_native_routes(self.page, Path(output))
        expect(self.page.locator("[data-metric=daily]")).to_have_text("1 / 20")
        self.assertEqual(self.audit(), [])

    def test_release_smoke_reuses_an_active_session_without_resetting_counters(self):
        self.start("?spanish&dark&liveLegacy")
        with TemporaryDirectory(prefix="guardrail-smoke-fixture-") as output:
            run_home_check(self.page, Path(output))
            run_home_check(self.page, Path(output))
        expect(self.page.locator("[data-metric='session']")).to_have_text("3 / 10")
        expect(self.page.locator("[data-metric='daily']")).to_have_text("3 / 20")
        self.assertEqual(self.audit(), [])

    def test_release_smoke_starts_with_less_than_ten_posts_left_today(self):
        self.page.goto(FEED)
        self.settings(sharedDailyLimit=3)
        with TemporaryDirectory(prefix="guardrail-smoke-fixture-") as output:
            run_home_check(self.page, Path(output))
        expect(self.page.locator("[data-metric='session']")).to_have_text("2 / 3")
        expect(self.page.locator("[data-metric='daily']")).to_have_text("2 / 3")
        self.assertEqual(self.audit(), [])

    def test_home_chrome_stays_hidden_after_reaching_the_daily_cap(self):
        self.settings(sharedDailyLimit=2)
        self.start("?spanish&dark&inlineSuggestions&virtual", post_count=2)
        expect(self.page.locator("[data-testid='whoToFollow']")).to_be_hidden()
        check_next(self.page)
        assert_home_contract(self.page)
        self.action("Next")
        expect(self.page.locator("[data-metric='daily']")).to_have_text("2 / 2")
        expect(self.page.locator("[data-testid='whoToFollow']")).to_be_hidden()
        expect(self.page.locator("#post-103")).to_have_attribute("data-focusdeck-post-limit-blocked", "true")

        blocked = self.page.locator("#post-103")
        self.assertEqual(blocked.evaluate("card => getComputedStyle(card, '::after').visibility"), "visible")
        self.assertIn("Limit reached", blocked.evaluate("card => getComputedStyle(card, '::after').content"))
        expect(blocked.locator("[data-testid=tweetText]")).to_be_hidden()

    def assert_grok_promotion_is_hidden(self, query):
        self.start(query)
        expect(self.page.locator("#grok-promotion")).to_be_hidden()
        expect(self.page.locator("#post-101 [data-testid='tweetText']")).to_be_visible()
        assert_home_contract(self.page)
        self.page.evaluate("""() => {
            const row = document.getElementById('grok-promotion').cloneNode(true);
            row.id = 'late-grok-promotion';
            row.removeAttribute('data-focusdeck-hidden-ui');
            document.getElementById('feed').append(row);
        }""")
        expect(self.page.locator("#late-grok-promotion")).to_be_hidden()
        if "grokList" in query:
            expect(self.page.locator("#post-101 [data-testid=tweetText] button")).to_be_visible()
        check_next(self.page)
        assert_home_contract(self.page)
        self.assertEqual(self.audit(), [])

    def test_legacy_grok_virtual_promotion_is_hidden_without_hiding_post_text(self):
        self.assert_grok_promotion_is_hidden("?spanish&dark&grokPromotion")

    def test_rebuilt_grok_virtual_promotion_is_hidden_without_hiding_post_text(self):
        self.assert_grok_promotion_is_hidden("?frame&dark&grokPromotion")

    def test_rebuilt_list_grok_promotion_and_delayed_content_are_hidden_without_hiding_posts(self):
        self.assert_grok_promotion_is_hidden("?rebuilt&spanish&dark&grokPromotion&grokList")
        self.page.evaluate("""() => {
            const row = document.createElement('li');
            row.id = 'hydrated-promotion';
            row.dataset.index = '4';
            document.querySelector('#grok-promotion').parentElement.append(row);
        }""")
        self.page.wait_for_timeout(100)
        self.page.locator("#hydrated-promotion").evaluate("e => e.innerHTML = '<div><button><div><p>Prueba en Grok Bot</p></div></button></div>'")
        expect(self.page.locator("#hydrated-promotion")).to_be_hidden()
        expect(self.page.locator("[data-focusdeck-focused=true]")).to_be_visible()
        self.assertEqual(self.audit(), [])

    def audit(self):
        return self.page.evaluate("JSON.parse(sessionStorage.getItem('audit') || '[]')")

    def test_live_legacy_sidebar_typography_and_even_action_icons(self):
        self.start("?spanish&dark&liveLegacy")
        assert_home_contract(self.page)
        native_font = self.page.locator("#post-101 [data-testid='tweetText']").evaluate(
            "el => getComputedStyle(el).fontFamily")
        for selector in ("[data-focusdeck-home-nav]", "[data-guardrail-post-metadata]",
                         "[data-guardrail-usage] dd", "[data-guardrail-action-row] button"):
            expect(self.page.locator(selector).first).to_have_css("font-family", native_font)
        icons = self.page.locator("[data-guardrail-action-row] svg")
        centers = icons.evaluate_all("els => els.map(el => { const r = el.getBoundingClientRect(); return r.x + r.width / 2; })")
        self.assertEqual(len(centers), 5)
        gaps = [b - a for a, b in zip(centers, centers[1:])]
        self.assertLessEqual(max(gaps) - min(gaps), 1)
        check_next(self.page)
        self.assertEqual(self.audit(), [])

    @unittest.skipIf(FIREFOX_FIXTURE, "The Firefox fixture has no installed extension manifest")
    def test_aire_identity_on_installed_surfaces(self):
        self.page.goto(FEED)
        expect(self.overlay.get_by_role("img", name="Aire", exact=True)).to_have_css("width", "46px")
        tab = self.context.new_page()
        tab.goto(f"{self.extension_url}/settings/settings.html")
        expect(tab).to_have_title("Aire Settings")
        expect(tab.get_by_role("img", name="Aire", exact=True)).to_have_css("width", "69px")
        expect(tab.locator(".masthead p")).to_have_text("Intentional browsing")
        art = tab.locator(".masthead img.landscape")
        art.evaluate("image => image.decode()")
        for width in (390, 1280):
            tab.set_viewport_size({"width": width, "height": 800})
            expect(art).to_be_visible()
            self.assertTrue(tab.locator(".masthead").evaluate(
                "header => header.scrollWidth === header.clientWidth && header.scrollHeight === header.clientHeight"))
        manifest = tab.evaluate("chrome.runtime.getManifest()")
        self.assertEqual((manifest["name"], manifest["action"]["default_title"]), ("Aire", "Aire"))
        tab.goto(f"{self.extension_url}/blocked/blocked.html?domain=example.org")
        expect(tab).to_have_title("Website blocked · Aire")
        expect(tab.get_by_role("img", name="Aire", exact=True)).to_have_css("width", "46px")

    def test_settings_identify_x_post_limits_and_sessions(self):
        self.start()
        tab = self.context.new_page()
        tab.goto(f"{self.extension_url}/settings/settings.html")
        limit = tab.get_by_role("region", name="Daily post limit on X")
        expect(limit.get_by_text("Only posts on X Home count", exact=False)).to_be_visible(timeout=3000)
        field = limit.get_by_role("spinbutton", name="X posts a day")
        expect(field).to_have_value("20")
        expect(limit.locator("#usageSummary")).to_have_text("1 of 20 X posts viewed today")
        field.fill("0")
        expect(limit.locator("#usageSummary")).to_have_text("1 X post viewed today. No daily limit set.")
        field.fill("1")
        expect(limit.locator("#usageSummary")).to_have_text("1 of 1 X post viewed today")
        sessions = tab.get_by_role("region", name="X sessions")
        expect(sessions.get_by_text("Clear unfinished session")).to_be_visible()
        sessions.get_by_role("button", name="Clear", exact=True).click()
        expect(tab.locator("#status")).to_have_text("Unfinished X session cleared")
        tab.reload()
        expect(limit.locator("#usageSummary")).to_have_text("1 of 20 X posts viewed today")
        tab.once("dialog", lambda dialog: dialog.accept())
        limit.get_by_role("button", name="Reset X post count").click()
        expect(tab.locator("#status")).to_have_text("Today's X post count reset")
        expect(limit.locator("#usageSummary")).to_have_text("0 of 20 X posts viewed today")

    def settings(self, **values):
        tab = self.context.new_page()
        tab.set_default_timeout(6500)
        tab.goto(f"{self.extension_url}/settings/settings.html")
        expect(tab.locator("#usageSummary")).to_contain_text("viewed today")
        for name, value in values.items():
            control = tab.locator(f"#{name}")
            if isinstance(value, bool):
                if control.is_checked() != value:
                    tab.locator(f'label[for="{name}"]').click()
                expect(control).to_be_checked(checked=value)
            else:
                control.fill(str(value))
        tab.locator("#applyChanges").click()
        expect(tab.locator("#status")).to_have_text("Changes saved")
        tab.close()
        self.page.bring_to_front()

    def action(self, label):
        self.page.get_by_role("group", name="Post actions", exact=True).get_by_role(
            "button", name=label, exact=True
        ).click()

    def like(self, id):
        self.focused(id)
        self.action("Like")

    def capture_home(self, name):
        destination = os.environ.get("FEED_SCREENSHOT_DIR")
        if destination:
            directory = Path(destination)
            directory.mkdir(parents=True, exist_ok=True)
            self.page.screenshot(path=directory / f"{name}.png", animations="disabled")

    def assert_home_geometry(self, post):
        footer = self.page.get_by_role("group", name="Post actions", exact=True)
        tabs = self.page.get_by_role("tablist")
        composer = self.page.locator("#composer")
        expect(tabs).to_be_in_viewport(ratio=1)
        expect(composer).to_be_in_viewport(ratio=1)
        expect(footer).to_be_in_viewport(ratio=1)
        card_box = post.bounding_box()
        footer_box = self.page.locator("[data-focusdeck-home-actions]").bounding_box()
        tabs_box, composer_box = tabs.bounding_box(), composer.bounding_box()
        top_limit = 80 if self.page.viewport_size["width"] <= 1040 else 24
        self.assertLessEqual(tabs_box["y"], top_limit, "The feed tabs should start near the top of the window")
        self.assertLessEqual(tabs_box["y"] + tabs_box["height"], composer_box["y"] + 1)
        self.assertGreaterEqual(card_box["y"], composer_box["y"] + composer_box["height"] - 1)
        self.assertLessEqual(card_box["y"], composer_box["y"] + composer_box["height"] + 24)
        self.assertAlmostEqual(card_box["y"] + card_box["height"], footer_box["y"], delta=2)
        self.assertAlmostEqual(card_box["x"], footer_box["x"], delta=2)
        self.assertAlmostEqual(card_box["width"], footer_box["width"], delta=2)
        for label in ["Repost", "Bookmark", "Like", "Dislike", "Next"]:
            expect(footer.get_by_role("button", name=label, exact=True)).to_be_in_viewport(ratio=1)
        expect(self.page.locator("#new-posts")).to_be_hidden()
        expect(self.page.locator("#drawers button").first).to_be_hidden()
        expect(self.page.locator("#drawers button").last).to_be_hidden()
        expect(self.page.locator("#add-feed")).to_be_hidden()
        expect(post.locator(".native-engagement")).to_be_hidden()
        expect(self.page.locator("[data-testid='SideNav_NewTweet_Button']")).to_be_hidden()

    def download_activity(self, page):
        with page.expect_download() as download:
            page.get_by_role("button", name="Export JSON").click()
        self.assertRegex(download.value.suggested_filename, r"^aire-activity-.*\.json$")
        return json.loads(download.value.path().read_text())

    @unittest.skipIf(FIREFOX_FIXTURE, "Screen time uses Chrome focus and idle events")
    def test_screen_time_follows_focused_sites_and_skips_background_navigation(self):
        self.context.route("https://*.example.org/**", lambda route: route.fulfill(
            body="<title>Screen time</title>", content_type="text/html"))
        self.page.goto("https://www.example.org/private?secret=hidden")
        self.page.bring_to_front()
        self.page.wait_for_timeout(1100)
        other = self.context.new_page()
        other.goto("https://docs.example.org/")
        other.bring_to_front()
        self.page.goto("https://background.example.org/")
        other.wait_for_timeout(1100)
        other.goto(f"{self.extension_url}/settings/settings.html")

        sites = other.locator("#screenTimeSites li")
        expect(sites).to_have_count(2)
        expect(sites.filter(has_text="docs.example.org")).to_be_visible()
        expect(sites.filter(has_text="example.org").filter(has_not_text="docs.")).to_be_visible()
        expect(other.locator("#screenTimeTotal")).not_to_have_text("No screen time recorded")
        history = self.worker.evaluate("""async () =>
          (await chrome.storage.local.get("guardrail:activity"))["guardrail:activity"]
        """)
        self.assertNotIn("secret", str(history))
        self.assertNotIn("private", str(history))
        self.assertNotIn("background.example.org", str(history))
        for domain in ["example.org", "docs.example.org"]:
            elapsed = sum(row["activeMs"] for row in history["rows"].values() if row["domain"] == domain)
            self.assertGreaterEqual(elapsed, 900)
        other.locator("#screenTimePeriod").get_by_text("Yesterday").click()
        expect(other.get_by_role("radio", name="Yesterday")).to_be_checked()
        expect(other.locator("#screenTimeTotal")).to_have_text("No screen time recorded")
        exported = self.download_activity(other)
        self.assertEqual(exported["version"], 1)
        self.assertEqual([visit["domain"] for visit in exported["timeline"]], ["example.org", "docs.example.org"])
        for visit in exported["timeline"]:
            duration = datetime.fromisoformat(visit["end"]) - datetime.fromisoformat(visit["start"])
            self.assertEqual(round(duration.total_seconds() * 1000), visit["activeMs"])
            self.assertEqual(visit["activeMs"], sum(row["activeMs"] for row in exported["activity"]
                                                    if row["domain"] == visit["domain"]))
        self.assertNotRegex(json.dumps(exported), r"secret|private|hidden|background.example.org|activeTabId")
        other.get_by_role("radio", name="Yesterday").focus()
        other.keyboard.press("ArrowRight")
        expect(other.get_by_role("radio", name="Last 7 days")).to_be_checked()
        expect(sites).to_have_count(2)
        other.locator("#screenTimePeriod").get_by_text("All time").click()
        expect(sites).to_have_count(2)
        other.once("dialog", lambda dialog: dialog.accept())
        other.get_by_role("button", name="Clear history").click()
        expect(other.locator("#activityStatus")).to_have_text("Activity history cleared.")
        expect(other.locator("#exportActivity")).to_be_disabled()
        empty = other.evaluate("""async () => chrome.runtime.sendMessage({type: 'guardrail:export-activity'})""")
        self.assertEqual(empty["data"]["timeline"], [])
        self.assertEqual(empty["data"]["activity"], [])

    @unittest.skipIf(FIREFOX_FIXTURE, "Screen time uses Chrome focus and idle events")
    def test_screen_time_while_idle_follows_real_tab_audio_and_mute_events(self):
        self.worker.evaluate("() => { globalThis.testIdleState = 'idle' }")
        self.context.route("https://media.example.org/**", lambda route: route.fulfill(content_type="text/html", body="""
          <button>Play</button>
          <script>
            document.querySelector("button").onclick = () => {
              const audio = new AudioContext();
              window.tone = audio.createOscillator();
              tone.connect(audio.destination);
              tone.start();
            };
          </script>
        """))
        settings = self.context.new_page()
        settings.goto(f"{self.extension_url}/settings/settings.html")
        self.page.bring_to_front()
        self.page.goto("https://media.example.org/")
        tab_id = self.worker.evaluate("async () => (await chrome.tabs.query({active:true, lastFocusedWindow:true}))[0].id")

        def wait_for_timer(counting):
            settings.wait_for_function("""async ([id, counting]) => {
              const state = (await chrome.storage.local.get("guardrail:activity"))["guardrail:activity"];
              return (state?.activeTabId === id) === counting;
            }""", arg=[tab_id, counting], polling=100, timeout=6500)

        self.page.get_by_role("button", name="Play").click()
        wait_for_timer(True)
        self.page.wait_for_timeout(1100)
        self.worker.evaluate("id => chrome.tabs.update(id, {muted:true})", tab_id)
        wait_for_timer(False)
        self.worker.evaluate("id => chrome.tabs.update(id, {muted:false})", tab_id)
        wait_for_timer(True)
        settings.bring_to_front()
        wait_for_timer(False)
        expect(settings.locator("#screenTimeSites li")).to_contain_text("media.example.org")
        self.page.bring_to_front()
        wait_for_timer(True)
        self.page.evaluate("tone.stop()")
        wait_for_timer(False)

    def test_settings_graphs_show_quarter_hours_on_hover_and_keep_older_totals(self):
        settings_url = f"{self.extension_url}/settings/settings.html"
        self.page.goto(settings_url)
        charts = self.page.locator("#activityCharts")
        expect(self.page.locator("#activityStatus")).to_have_text("No activity recorded yet.")
        expect(charts).to_be_hidden()
        expect(self.page.get_by_role("heading", name="Feed", exact=True)).to_have_count(0)
        expect(self.page.get_by_role("table")).to_have_count(0)

        seed = """async () => {
          const rows = {
            earlier: {
              hour: Date.UTC(2026, 9, 25, 0), timezoneOffset: -60,
              domain: "x.com", blockedAttempts: 0, activeMs: 60000
            },
            quarter: {
              start: Date.UTC(2026, 9, 25, 0, 15), timezoneOffset: -60,
              domain: "x.com", blockedAttempts: 0, activeMs: 120000
            },
            docs: {
              start: Date.UTC(2026, 9, 25, 0, 15), timezoneOffset: -60,
              domain: "docs.example.org", blockedAttempts: 0, activeMs: 3700000
            },
            blocked: {
              start: Date.UTC(2026, 9, 25, 17, 45), timezoneOffset: 0,
              domain: "example.com", blockedAttempts: 4, activeMs: 0
            }
          };
          await chrome.storage.local.set({ "guardrail:activity": { rows } });
        }"""
        (self.page if FIREFOX_FIXTURE else self.worker).evaluate(seed)
        self.page.reload()

        expect(charts).to_be_visible()
        self.page.locator("#screenTimePeriod").get_by_text("All time").click()
        expect(self.page.locator("#screenTimeTotal")).to_have_text("1h 4m 40s")
        expect(self.page.locator("#screenTimeSites li")).to_have_text(["docs.example.org1h 1m 40s", "x.com3m 0s"])
        expect(self.page.locator("#screenTimeSites .meter")).to_have_count(2)
        expect(self.page.locator("#applyChanges")).to_be_disabled()
        self.capture_home("screen-time")
        self.page.set_viewport_size({"width": 360, "height": 800})
        self.page.emulate_media(color_scheme="dark")
        report = self.page.locator("#screenTime")
        self.assertTrue(report.evaluate("el => el.scrollWidth <= el.clientWidth"))
        expect(report.get_by_role("radio", name="All time")).to_be_checked()
        self.capture_home("screen-time-narrow-dark")
        intro = self.page.locator(".activity-intro")
        self.assertTrue(intro.evaluate("el => el.scrollWidth <= el.clientWidth"))
        if not FIREFOX_FIXTURE:
            exported = self.download_activity(self.page)
            self.assertEqual(exported["timeline"], [])
            self.assertEqual(len(exported["activity"]), 4)
            self.assertEqual(sum(row["blockedAttempts"] for row in exported["activity"]), 4)
            self.assertTrue(any("hour" in row for row in exported["activity"]))
            if destination := os.environ.get("FEED_SCREENSHOT_DIR"):
                intro.screenshot(path=Path(destination) / "activity-actions-dark.png")
        self.page.set_viewport_size({"width": 1280, "height": 800})
        self.page.emulate_media(color_scheme="light")
        active = charts.get_by_role("group", name="Active time on X in 15-minute intervals")
        blocked = charts.get_by_role("group", name="Blocked visits in 15-minute intervals")
        expect(active.get_by_role("button")).to_have_count(96)
        expect(active.get_by_role("button", name="01:15–01:30 · 2m 0s")).to_be_visible()
        blocked.get_by_role("button", name="17:30–17:45 · 0 visits").hover()
        readout = blocked.locator("..").locator(".activity-chart-readout")
        expect(readout).to_have_text("17:30–17:45 · 0 visits", timeout=350)
        blocked.get_by_role("button", name="17:45–18:00 · 4 visits").hover()
        expect(readout).to_have_text("17:45–18:00 · 4 visits", timeout=350)
        charts.get_by_text("Earlier activity in hourly intervals").click()
        earlier = charts.get_by_role("group", name="Active time on X in 60-minute intervals")
        expect(earlier.get_by_role("button", name="01:00–02:00 · 1m 0s")).to_be_visible()
        self.capture_home("settings-activity")

        self.page.once("dialog", lambda dialog: dialog.accept())
        self.page.get_by_role("button", name="Clear history").click()
        expect(charts).to_be_hidden()
        expect(self.page.locator("#activityStatus")).to_have_text("Activity history cleared.")
        expect(self.page.locator("#screenTimeSites li")).to_have_count(0)

    def test_profile_keeps_navigation_and_usage_and_allows_normal_scrolling(self):
        self.settings(sharedDailyLimit=2)
        self.start(post_count=2)
        usage = self.page.get_by_role("region", name="X usage")
        expect(usage.locator('[data-metric="session"]')).to_have_text("1 / 2")
        expect(usage.locator('[data-metric="daily"]')).to_have_text("1 / 2")
        if not FIREFOX_FIXTURE:
            expect(usage.locator('[data-metric="visit"]')).to_have_text(re.compile(r"(?:<1s|[0-9]+m [0-9]+s)"))
            expect(usage.locator('[data-metric="week"]')).to_have_text(re.compile(r"(?:<1s|[0-9]+m [0-9]+s)"))
        navigation = self.page.get_by_role("navigation", name="Primary")
        expect(navigation.get_by_role("link", name="Settings")).to_have_attribute("href", "/settings")
        navigation.get_by_role("link", name="Profile").click()
        expect(self.page).to_have_url("https://x.com/founder")
        expect(self.page.locator("#post-101")).to_be_visible()
        expect(self.page.locator("#post-102")).to_be_visible()
        expect(self.page.get_by_role("group", name="Post actions", exact=True)).to_have_count(0)
        expect(self.overlay.get_by_role("button", name="Open", exact=True)).to_have_count(0)
        expect(self.overlay.get_by_role("button", name="Save", exact=True)).to_have_count(0)
        expect(navigation.get_by_role("link")).to_have_count(4)
        expect(usage.locator('[data-metric="daily"]')).to_have_text("1 / 2")
        expect(navigation.get_by_role("link", name="Settings")).to_be_visible()
        self.page.mouse.move(750, 490)
        self.page.mouse.wheel(0, 550)
        self.page.wait_for_function("window.scrollY > 0")
        expect(usage).to_be_in_viewport(ratio=1)
        expect(usage.locator('[data-metric="daily"]')).to_have_text("1 / 2")
        self.capture_home("x-profile-scroll")
        self.page.set_viewport_size({"width": 900, "height": 660})
        expect(usage).to_be_in_viewport(ratio=1)

    def test_direct_profiles_tweet_and_search_do_not_start_or_charge_a_home_session(self):
        for markup in ("", "&frame"):
            for route in ("/founder", "/someone", "/someone/status/101", "/i/web/status/101", "/search?q=technology"):
                with self.subTest(markup=markup, route=route):
                    separator = "&" if "?" in route else "?"
                    self.page.goto("https://x.com" + route + separator + "spanish&dark" + markup)
                    expect(self.page.locator("#post-101")).to_be_visible()
                    expect(self.page.locator("[data-metric='daily']")).to_have_text("0 / 20")
                    expect(self.page.locator("[data-focusdeck-focused]")).to_have_count(0)
                    expect(self.page.get_by_role("group", name="Post actions", exact=True)).to_have_count(0)
                    expect(self.overlay.get_by_role("button", name=re.compile(r"^Start "))).to_be_hidden()
                    navigation = self.page.get_by_role("navigation", name="Primary")
                    expect(navigation.get_by_role("link", name="Perfil")).to_have_attribute("href", "https://x.com/founder")
                    self.page.mouse.move(750, 490)
                    self.page.mouse.wheel(0, 550)
                    self.page.wait_for_function("window.scrollY > 0")
                    expect(self.page.locator("[data-metric='daily']")).to_have_text("0 / 20")
                    self.page.reload()
                    expect(self.page.locator("#post-101")).to_be_visible()
                    expect(self.page.locator("[data-metric='daily']")).to_have_text("0 / 20")

    def test_direct_route_round_trip_preserves_the_home_session_and_quota(self):
        self.start("?spanish&dark")
        for route in ("/someone", "/someone/status/101", "/search?q=technology"):
            self.page.goto("https://x.com" + route)
            expect(self.page.locator("#post-101")).to_be_visible()
            expect(self.page.locator("[data-focusdeck-focused]")).to_have_count(0)
            expect(self.page.locator("[data-metric='daily']")).to_have_text("1 / 20")
        self.page.goto(FEED + "?spanish&dark")
        self.focused(101)
        expect(self.page.locator("[data-metric='session']")).to_have_text("1 / 10")
        check_next(self.page)
        self.page.go_back()
        expect(self.page.locator("[data-focusdeck-focused]")).to_have_count(0)
        expect(self.page.locator("[data-metric='daily']")).to_have_text("2 / 20")
        self.page.go_forward()
        expect(self.page.locator("[data-focusdeck-focused='true']")).to_be_visible()
        expect(self.page.locator("[data-metric='daily']")).to_have_text("2 / 20")
        assert_home_contract(self.page)
        self.assertEqual(self.audit(), [])

    def test_direct_profiles_tweet_and_search_stay_readable_after_the_daily_cap(self):
        self.settings(sharedDailyLimit=2)
        self.start(post_count=2)
        self.action("Next")
        self.focused(102)
        expect(self.page.locator("[data-metric='daily']")).to_have_text("2 / 2")
        for route in ("/someone", "/someone/status/101", "/search?q=technology"):
            self.page.goto("https://x.com" + route)
            expect(self.page.locator("#post-101")).to_be_visible()
            expect(self.page.locator("#post-102")).to_be_visible()
            expect(self.page.locator("[data-metric='daily']")).to_have_text("2 / 2")
            expect(self.page.locator("[data-focusdeck-focused]")).to_have_count(0)
            expect(self.page.get_by_role("group", name="Post actions", exact=True)).to_have_count(0)
            self.page.mouse.move(750, 490)
            self.page.mouse.wheel(0, 550)
            self.page.wait_for_function("window.scrollY > 0")

    def test_x_settings_keeps_its_native_columns_without_a_usage_panel_overlap(self):
        self.page.goto("https://x.com/settings/account?spanish&dark")
        expect(self.page.get_by_role("heading", name="Account settings", exact=True)).to_be_visible()
        expect(self.page.locator("[data-guardrail-usage]")).to_have_count(0)
        expect(self.page.locator("header[role='banner']")).to_be_hidden()
        self.assert_simple_navigation()
        expect(self.page.locator("#settings-detail")).to_be_in_viewport(ratio=1)
        expect(self.page.locator("[data-focusdeck-focused]")).to_have_count(0)
        self.start("?spanish&dark")
        self.page.evaluate("history.pushState(null, '', '/settings/account'); renderRoute()")
        expect(self.page.get_by_role("heading", name="Account settings", exact=True)).to_be_visible()
        expect(self.page.locator("[data-guardrail-usage]")).to_have_count(0)
        expect(self.page.locator("header[role='banner']")).to_be_hidden()
        self.page.go_back()
        self.focused(101)
        expect(self.page.locator("[data-metric='daily']")).to_have_text("1 / 20")
        assert_home_contract(self.page)
        self.page.go_forward()
        expect(self.page.locator("[data-guardrail-usage]")).to_have_count(0)
        expect(self.page.locator("#settings-detail")).to_be_in_viewport(ratio=1)

    def test_direct_unavailable_post_keeps_native_error_without_spending_quota(self):
        self.page.goto("https://x.com/someone/status/101?missingPost&spanish&dark")
        expect(self.page.get_by_role("heading", name="Post unavailable", exact=True)).to_be_visible()
        expect(self.page.locator("[data-metric='daily']")).to_have_text("0 / 20")
        expect(self.page.locator("[data-focusdeck-focused]")).to_have_count(0)
        expect(self.page.get_by_role("group", name="Post actions", exact=True)).to_have_count(0)
        expect(self.overlay.get_by_role("button", name=re.compile(r"^Start "))).to_be_hidden()
        self.start("?spanish&dark")
        expect(self.page.locator("[data-metric='daily']")).to_have_text("1 / 20")

    def test_native_explore_search_encodes_special_characters_without_counting(self):
        self.page.goto("https://x.com/someone?spanish&dark")
        self.page.get_by_role("navigation", name="Primary").get_by_role("link", name="Search", exact=True).click()
        expect(self.page).to_have_url("https://x.com/explore")
        field = self.page.get_by_role("searchbox", name="Search X")
        expect(field).to_be_visible()
        field.fill("a&b #tag/é")
        field.press("Enter")
        expect(self.page.get_by_role("heading", name="Search results for a&b #tag/é", exact=True)).to_be_visible()
        url = urlparse(self.page.url)
        self.assertEqual(parse_qs(url.query)["q"], ["a&b #tag/é"])
        self.assertEqual(url.fragment, "")
        expect(self.page.locator("[data-metric='daily']")).to_have_text("0 / 20")
        self.assert_simple_navigation()

    def test_post_actions_reuse_native_icons_and_show_timestamp_and_views(self):
        self.start("?spanish&dark")
        self.page.evaluate("""document.getElementById('new-posts').insertAdjacentHTML(
            'afterend', '<button id="late-new-posts">Mostrar 71 posts</button>')""")
        expect(self.page.locator("#late-new-posts")).to_be_hidden()
        footer = self.page.get_by_role("group", name="Post actions", exact=True)
        self.assertEqual(footer.get_by_role("button").evaluate_all(
            "buttons => buttons.map(button => button.getAttribute('aria-label'))"),
            ["Repost", "Bookmark", "Like", "Dislike", "Next"])
        for label, count in [("Repost", "12"), ("Like", "24"), ("Bookmark", "16")]:
            expect(footer.get_by_role("button", name=label, exact=True)).to_have_text(count)
        like_icon = footer.get_by_role("button", name="Like", exact=True).locator("svg")
        expect(like_icon.locator("g")).to_have_attribute("transform", "translate(1 2)")
        expect(like_icon.locator("path")).to_have_attribute("stroke-width", "2.4px")
        expect(like_icon.locator("path")).to_have_attribute("fill", "none")
        for label, source in [("Repost", "retweet"), ("Bookmark", "bookmark")]:
            path = self.page.locator(f"#post-101 [data-testid='{source}'] svg path").get_attribute("d")
            expect(footer.get_by_role("button", name=label, exact=True).locator("path")).to_have_attribute("d", path)
        metadata = self.page.locator("[data-guardrail-post-metadata]")
        expect(metadata.locator("time")).to_have_attribute("datetime", "2026-12-14T12:00:00.000Z")
        expect(metadata.locator("time")).to_be_in_viewport(ratio=1)
        expect(metadata.locator("strong")).to_have_text("340")
        metadata.get_by_role("link", name="340 Visualizaciones").click()
        self.action("Repost")
        bookmark = footer.get_by_role("button", name="Bookmark", exact=True)
        bookmark.click()
        expect(bookmark).to_have_attribute("aria-pressed", "true")
        expect(bookmark).to_have_text("17")
        bookmark.click()
        expect(bookmark).to_have_attribute("aria-pressed", "false")
        expect(bookmark).to_have_text("16")
        self.focused(101)
        self.assertEqual(self.audit(), ["views:101", "repost-menu:101", "bookmark:101", "unbookmark:101"])
        self.assert_home_geometry(self.page.locator("#post-101"))
        expect(self.page.locator("[data-focusdeck-home-actions]")).to_have_css("background-color", "rgb(0, 0, 0)")
        expect(self.page.locator("#post-101")).to_have_css("box-shadow", "none")
        self.capture_home("x-home-dark-engagement")

    def test_rebuilt_post_reads_views_from_engagement_metadata(self):
        self.start("?frame&spanish&aggregateViews")
        metadata = self.page.locator("[data-guardrail-post-metadata]")
        expect(metadata.get_by_role("link", name="12.345 Visualizaciones")).to_have_attribute(
            "href", "https://x.com/founder/status/101")
        expect(metadata.locator("time")).not_to_have_text("")
        self.assert_home_geometry(self.page.locator("#post-101"))

    def test_unavailable_view_count_keeps_the_link_to_post_details(self):
        self.start("?frame&missingViews")
        metadata = self.page.locator("[data-guardrail-post-metadata]")
        expect(metadata.get_by_role("link", name="Views", exact=True)).to_have_attribute(
            "href", "https://x.com/founder/status/101")
        expect(metadata.locator("strong")).to_have_text("")

    def test_post_menu_puts_native_share_first_and_dislike_still_advances(self):
        self.start("?spanish&menus")
        card = self.page.locator("#post-101")
        more = card.get_by_role("button", name="More", exact=True)
        menu = self.page.get_by_role("menu")
        expect(menu).to_have_count(0)
        dislike = self.page.get_by_role("group", name="Post actions").get_by_role("button", name="Dislike")
        expect(dislike.locator("svg")).to_be_visible()
        expect(dislike.locator("svg path")).to_have_count(2)
        icon = dislike.locator("svg").inner_html()
        more.click()
        share = menu.get_by_role("menuitem").first
        expect(share).to_have_text("Compartir")
        expect(share.locator("path")).to_have_attribute(
            "d", card.locator("[data-testid='share'] path").get_attribute("d"))
        expect(menu.get_by_role("menuitem", name="No me interesa este post")).to_have_count(0)
        expect(menu.get_by_role("menuitem", name="Mute user")).to_be_visible()
        self.assertEqual(dislike.locator("svg").inner_html(), icon)
        self.capture_home("x-home-post-menu")
        share.click()
        expect(menu.get_by_role("menuitem", name="Copy link to post")).to_be_visible()
        self.focused(101)
        self.assertEqual(self.audit(), ["share-menu:101"])
        menu.get_by_role("menuitem", name="Copy link to post").click()
        self.action("Repost")
        expect(menu.get_by_role("menuitem", name="Repost this post")).to_be_visible()
        expect(menu.get_by_role("menuitem", name="Compartir")).to_have_count(0)
        menu.get_by_role("menuitem", name="Repost this post").click()
        more.click()
        expect(menu.get_by_role("menuitem").first).to_have_text("Compartir")
        self.action("Dislike")
        self.focused(102)
        self.assertEqual(self.audit(), ["share-menu:101", "repost-menu:101", "not-interested:101"])

    def test_rebuilt_sidebar_and_timeline_stay_clean_after_spa_navigation(self):
        self.start("?spanish")
        navigation = self.page.get_by_role("navigation", name="Primary")
        for _ in range(2):
            self.page.evaluate("remountNavigation()")
            expect(navigation.locator("[data-guardrail-nav-item]")).to_have_count(4)
            names = navigation.locator("[data-guardrail-nav-item]").evaluate_all(
                "controls => controls.map(control => control.getAttribute('aria-label'))")
            self.assertEqual(names, ["Home", "Search", "Settings", "Perfil"])
            styles = navigation.locator("[data-guardrail-nav-item]").evaluate_all("""controls => controls.map(control => {
                const style = getComputedStyle(control);
                const icon = control.querySelector('svg').getBoundingClientRect();
                return [style.fontFamily, style.fontSize, style.fontWeight, icon.width, icon.height];
            })""")
            self.assertTrue(all(style == styles[0] for style in styles))
            expect(self.page.locator("#native-compose-copy")).to_be_hidden()
            expect(self.page.get_by_text("College Football", exact=True)).to_be_hidden()
            expect(self.page.locator("#add-feed")).to_be_hidden()
            expect(self.page.locator("#composer button")).to_be_visible()
            expect(self.page.get_by_role("button", name="Para ti")).to_have_attribute("aria-selected", "true")
            following = self.page.get_by_role("button", name="Siguiendo")
            following.click()
            expect(following).to_have_attribute("aria-selected", "true")
            self.page.evaluate("""document.querySelector('#replacement-tabs').insertAdjacentHTML(
                'beforeend', '<button data-slot="xds-tabs-trigger">Another feed</button>')""")
            expect(self.page.get_by_text("Another feed", exact=True)).to_be_hidden()
            navigation.get_by_role("link", name="Perfil").click()
            expect(self.page).to_have_url("https://x.com/founder")
            expect(self.page.locator("#native-compose-copy")).to_be_hidden()
            self.page.go_back()
            self.focused(101)

    def assert_simple_navigation(self):
        nav = self.page.locator("[data-focusdeck-home-nav]")
        expect(nav).to_be_visible()
        self.assertEqual(nav.get_by_role("link").evaluate_all("els => els.map(el => el.getAttribute('aria-label'))"),
                         ["Home", "Search", "Settings", "Perfil" if self.page.locator("html").get_attribute("lang") == "es" else "Profile"])
        for label, href in [("Home", "/home"), ("Search", "/explore"), ("Settings", "/settings")]:
            link = nav.get_by_role("link", name=label, exact=True)
            expect(link).to_have_attribute("href", href)
            expect(link).to_be_in_viewport(ratio=1)
            expect(link.locator("svg")).to_be_visible()
        expect(nav.locator("input")).to_have_count(0)
        expect(self.page.locator("header[role=banner]")).to_be_hidden()
        expect(self.page.locator("[data-testid=sidebarColumn]")).to_be_hidden()
        expect(self.page.locator("[data-testid=GrokDrawer], [data-testid=DMDrawer]").first).to_be_hidden()

    def test_sidebar_search_uses_native_explore_and_can_always_return_home(self):
        self.start()
        navigation = self.page.locator("[data-focusdeck-home-nav]")
        navigation.get_by_role("link", name="Profile").click()
        navigation.get_by_role("link", name="Search", exact=True).click()
        expect(self.page).to_have_url("https://x.com/explore")
        self.assert_simple_navigation()
        field = self.page.get_by_role("searchbox", name="Search X")
        field.fill("tech startups")
        field.press("Enter")
        expect(self.page.get_by_role("heading", name="Search results for tech startups")).to_be_visible()
        self.assert_simple_navigation()
        navigation.get_by_role("link", name="Home", exact=True).click()
        self.focused(101)
        expect(self.page.locator("[data-metric=daily]")).to_have_text("1 / 20")
        assert_home_contract(self.page)

    def test_direct_supported_pages_keep_navigation_without_charging_home(self):
        routes = sorted(DIRECT_NATIVE_ROUTES) + ["/someone/status/101/photo/1", "/someone/status/101/video/1", "/i/web/status/101/photo/1"]
        for width in [1440, 900]:
            self.page.set_viewport_size({"width": width, "height": 900})
            for route in routes:
                with self.subTest(width=width, route=route):
                    self.page.goto("https://x.com" + route)
                    expect(self.page).to_have_url("https://x.com" + route)
                    self.assert_simple_navigation()
                    expect(self.page.locator("[data-metric=daily]")).to_have_text("0 / 20")
                    expect(self.page.locator("[data-focusdeck-focused]")).to_have_count(0)
                    expect(self.page.get_by_role("group", name="Post actions", exact=True)).to_have_count(0)
                    if route in ["/search-advanced", "/i/display"] or route.startswith("/compose/"):
                        expect(self.page.locator("[data-guardrail-usage]")).to_be_hidden()
                    self.assertLessEqual(self.page.evaluate("document.documentElement.scrollWidth"), width + 1)

    def test_direct_media_view_keeps_sidebar_and_native_controls_clear(self):
        for width in [1440, 900, 760]:
            for route in ["/someone/status/101/photo/1", "/someone/photo"]:
                with self.subTest(width=width, route=route):
                    self.page.set_viewport_size({"width": width, "height": 900})
                    self.page.goto("https://x.com" + route)
                    if width == 760:
                        self.page.evaluate("window.scrollTo(0, 12)")
                    self.assert_simple_navigation()
                    nav = self.page.locator("[data-focusdeck-home-nav]").bounding_box()
                    viewer = self.page.locator("#media-dialog").bounding_box()
                    if width > 860:
                        self.assertGreaterEqual(viewer["x"], nav["x"] + nav["width"])
                    else:
                        self.assertGreaterEqual(viewer["y"], nav["y"] + nav["height"])
                    expect(self.page.locator("[data-guardrail-usage]")).to_be_hidden()
                    expect(self.page.get_by_role("img", name="Native photo")).to_be_visible()
                    close = self.page.get_by_role("button", name="Close media", exact=True)
                    expect(close).to_be_in_viewport(ratio=1)
                    close.click()
                    expect(self.page.locator("#media-layer")).to_be_hidden()
                    expect(self.page.locator("[data-guardrail-usage]")).to_be_visible()
                    expect(self.page.locator("[data-metric=daily]")).to_have_text("0 / 20")

    def test_unsupported_direct_urls_redirect_home_without_spending_quota(self):
        for route in sorted(REDIRECT_ROUTES):
            with self.subTest(route=route):
                self.page.goto("https://x.com" + route)
                expect(self.page).to_have_url(FEED)
                self.assert_simple_navigation()
                expect(self.overlay.get_by_role("button", name="Start 10-post session")).to_be_visible()
                expect(self.page.locator("[data-metric=daily]")).to_have_text("0 / 20")
        self.page.reload()
        expect(self.page).to_have_url(FEED)
        expect(self.page.locator("[data-metric=daily]")).to_have_text("0 / 20")

    def test_unsupported_spa_routes_restore_home_without_counting_the_other_page(self):
        self.start()
        self.page.evaluate("history.pushState(null, '', '/messages'); renderRoute()")
        expect(self.page).to_have_url(FEED)
        self.focused(101)
        expect(self.page.locator("[data-metric=session]")).to_have_text("1 / 10")
        expect(self.page.locator("[data-metric=daily]")).to_have_text("1 / 20")
        self.assert_simple_navigation()
        self.assertEqual(self.audit(), [])

    def test_disabled_extension_leaves_unsupported_direct_urls_native(self):
        tab = self.context.new_page()
        tab.goto(f"{self.extension_url}/settings/settings.html")
        expect(tab.locator("#usageSummary")).to_contain_text("viewed today")
        tab.evaluate("chrome.storage.local.set({'focusdeck:site-settings': {x: {enabled: false}}})")
        tab.close()
        self.page.bring_to_front()
        self.page.goto("https://x.com/messages")
        self.page.wait_for_timeout(250)
        expect(self.page).to_have_url("https://x.com/messages")
        expect(self.page.locator("[data-focusdeck-home-nav]")).to_have_count(0)
        expect(self.page.locator("header[role=banner]")).to_be_visible()

    def test_authentication_urls_remain_native_and_login_can_transition_to_home(self):
        for route in sorted(AUTH_ROUTES):
            with self.subTest(route=route):
                self.page.goto("https://x.com" + route)
                self.page.wait_for_timeout(250)
                expect(self.page).to_have_url("https://x.com" + route)
                expect(self.page.locator("[data-focusdeck-home-nav]")).to_have_count(0)
                expect(self.page.locator("header[role=banner]")).to_be_visible()
        self.page.evaluate("history.pushState(null, '', '/home'); renderRoute()")
        self.assert_simple_navigation()
        expect(self.overlay.get_by_role("button", name="Start 10-post session")).to_be_visible()
        expect(self.page.locator("[data-metric=daily]")).to_have_text("0 / 20")

    def test_connected_x_routes_keep_the_same_sidebar_and_do_not_count_posts(self):
        routes = ["/explore", "/search?q=test", "/settings", "/settings/account", "/settings/privacy_and_safety",
                  "/settings/notifications", "/settings/explore", "/someone", "/someone/media", "/someone/followers",
                  "/someone/status/101", "/someone/status/101/analytics"]
        for width in [1440, 900]:
            self.page.set_viewport_size({"width": width, "height": 900})
            for route in routes:
                with self.subTest(width=width, route=route):
                    self.page.goto("https://x.com" + route)
                    self.assert_simple_navigation()
                    expect(self.page.locator("[data-focusdeck-focused]")).to_have_count(0)
                    if route.startswith("/settings"):
                        expect(self.page.locator("[data-guardrail-usage]")).to_have_count(0)
                    else:
                        expect(self.page.locator("[data-metric=daily]")).to_have_text("0 / 20")
                    if route.startswith("/settings") and route != "/settings/explore":
                        expect(self.page.locator("#settings-detail")).to_be_in_viewport(ratio=1)
                    self.assertLessEqual(self.page.evaluate("document.documentElement.scrollWidth"), width + 1)
        self.page.locator("[data-focusdeck-home-nav]").get_by_role("link", name="Home", exact=True).click()
        expect(self.overlay.get_by_role("button", name="Start 10-post session")).to_be_visible()

    def test_signed_in_release_gate_checks_native_routes_and_restores_home(self):
        self.start("?spanish&dark")
        self.page.locator("#post-101").evaluate("el => el.insertAdjacentHTML('beforeend', '<a href=\"/founder/status/101/photo/1\">Photo</a>')")
        with TemporaryDirectory(prefix="guardrail-native-smoke-") as output:
            check_native_routes(self.page, Path(output))
        expect(self.page.locator("[data-metric=daily]")).to_have_text("1 / 20")
        self.assertEqual(self.audit(), [])

    def test_release_gate_counts_new_home_posts_after_x_refreshes_but_not_native_pages(self):
        self.start()
        self.page.evaluate("sessionStorage.setItem('nextHomeFirstId', '201')")
        with TemporaryDirectory(prefix="guardrail-fresh-home-") as output:
            check_native_routes(self.page, Path(output))
            results = json.loads((Path(output) / "routes.json").read_text())
        self.assertEqual([entry["new_post_charged"] for entry in results if entry["route"] == "home-return"], [1, 1])
        expect(self.page.locator("[data-metric=daily]")).to_have_text("3 / 20")
        expect(self.page.locator("[data-metric=session]")).to_have_text("3 / 10")
        self.assertEqual(self.audit(), [])

    def test_explore_settings_and_account_settings_history_keep_sidebar_and_home_link(self):
        self.page.goto("https://x.com/explore")
        self.page.get_by_role("link", name="Explore settings", exact=True).click()
        expect(self.page.get_by_role("dialog", name="Explore settings", exact=True)).to_be_visible()
        self.assert_simple_navigation()
        self.page.get_by_role("link", name="Close Explore settings", exact=True).click()
        nav = self.page.locator("[data-focusdeck-home-nav]")
        nav.get_by_role("link", name="Settings", exact=True).click()
        self.page.get_by_role("link", name="Your account", exact=True).click()
        self.assert_simple_navigation()
        self.page.go_back()
        self.assert_simple_navigation()
        self.page.go_forward()
        self.assert_simple_navigation()
        nav.get_by_role("link", name="Home", exact=True).click()
        expect(self.overlay.get_by_role("button", name="Start 10-post session")).to_be_visible()

    def test_recovery_pauses_playing_video_and_restores_the_same_count(self):
        self.start("?playing")
        self.page.locator("#post-101").get_by_role("button", name="Play test video").click()
        self.page.wait_for_function("window.testVideo && !testVideo.paused && testVideo.currentTime > 0")
        self.page.evaluate("document.getElementById('feed-header').hidden = document.getElementById('composer').hidden = true")
        expect(self.overlay.get_by_role("button", name="Retry")).to_be_visible()
        expect(self.page.locator("#post-101")).to_be_hidden()
        self.page.wait_for_function("testVideo.paused")
        self.page.evaluate("document.getElementById('composer').hidden = false")
        self.focused(101)
        expect(self.page.locator("[data-metric=daily]")).to_have_text("1 / 20")
        self.assertEqual(self.audit(), [])

    def test_advancing_stops_playing_video_after_next_like_and_not_interested(self):
        self.start("?playing")
        for post_id, action in enumerate(["Next", "Like", "Dislike"], start=101):
            with self.subTest(action=action):
                self.focused(post_id)
                self.page.locator(f"#post-{post_id}").get_by_role("button", name="Play test video").click()
                self.page.wait_for_function("window.testVideo && !window.testVideo.paused && window.testVideo.currentTime > 0")
                self.action(action)
                self.focused(post_id + 1)
                self.page.wait_for_function("window.testVideo.paused")
                if action == "Next":
                    self.page.evaluate("() => { window.testVideo.play().catch(() => {}); }")
                    self.page.wait_for_function("window.testVideo.paused")

    def test_home_only_shows_curated_navigation_and_keeps_the_composer_at_the_top(self):
        self.start("?spanish")
        primary = self.page.get_by_role("navigation", name="Primary")
        expect(primary.get_by_role("link", name="Perfil")).to_be_visible()
        self.capture_home("x-home-spanish-desktop")
        self.assert_home_geometry(self.page.locator("#post-101"))
        expect(primary.get_by_role("link", name="Notifications")).to_have_count(0)
        expect(primary.get_by_role("link", name="Chats")).to_have_count(0)
        expect(self.page.locator("aside[data-testid]")).to_be_hidden()
        tabs = self.page.get_by_role("tablist")
        expect(tabs.get_by_role("tab")).to_have_text(["Para ti", "Siguiendo"])
        self.page.evaluate("""document.querySelector('[role="tablist"]').insertAdjacentHTML(
            'beforeend', '<button type="button" role="tab">Another feed</button>')""")
        expect(tabs.get_by_role("tab")).to_have_text(["Para ti", "Siguiendo"])
        tabs.get_by_role("tab", name="Siguiendo").click()
        expect(tabs.get_by_role("tab", name="Siguiendo")).to_have_attribute("aria-selected", "true")
        self.focused(101)
        self.assertTrue(self.page.locator("#post-101").evaluate(
            "node => Math.abs(node.getBoundingClientRect().x + node.offsetWidth / 2 - window.innerWidth / 2) <= 2"
        ))
        expect(self.overlay.get_by_role("button", name="Open", exact=True)).to_have_count(0)
        expect(self.overlay.get_by_role("button", name="Save", exact=True)).to_have_count(0)

    def test_next_waits_for_a_delayed_virtual_batch_once(self):
        self.start("?virtual&short")
        self.page.evaluate("""() => {
            document.body.style.height = '100vh';
            window.addEventListener('resize', () => {
                document.body.addEventListener('scroll', () => setTimeout(() => {
                    insertPost(102);
                    insertPost(103);
                }, 250), {once:true});
            }, {once:true});
        }""")
        self.action("Next")
        self.focused(102)
        expect(self.page.locator("[data-metric=daily]")).to_have_text("2 / 20")
        expect(self.page.locator("#post-103")).to_be_hidden()
        self.assertEqual(self.audit(), [])

    def test_next_loads_more_rows_in_a_body_scrolled_virtual_timeline(self):
        self.start("?virtual&frame")
        self.page.evaluate("""() => {
            document.body.style.height = '100vh';
            const feed = document.querySelector('#feed');
            while (feed.children.length > 4) feed.lastElementChild.remove();
            let last = 104;
            document.body.addEventListener('scroll', () => {
                const position = Math.floor(document.body.scrollTop / 370);
                while (last < 104 + position) insertPost(++last);
                while (feed.children.length > 6) feed.firstElementChild.remove();
            });
        }""")
        for number in range(2, 11):
            self.action("Next")
            self.focused(100 + number)
            self.assert_home_geometry(self.page.locator(f"#post-{100 + number}"))
            expect(self.page.locator("[data-metric=daily]")).to_have_text(f"{number} / 20")
        expect(self.page.locator("#post-101")).to_have_count(0)
        expect(self.page.locator("#post-111")).to_have_count(1)
        expect(self.page.locator("#post-111")).to_be_hidden()
        self.page.set_viewport_size({"width": 950, "height": 800})
        self.page.wait_for_function("""() => document.querySelector('[data-guardrail-usage]').getBoundingClientRect().bottom
            <= document.querySelector('[role=tablist]').getBoundingClientRect().top + 1""")
        self.assert_home_geometry(self.page.locator("#post-110"))
        self.assertGreater(self.page.evaluate("document.body.scrollTop"), 2000)
        self.assertEqual(self.page.evaluate("window.scrollY"), 0)
        self.assertEqual(self.audit(), [])

    def test_virtual_feed_keeps_the_tabs_composer_and_buttons_in_place(self):
        self.start("?spanish&virtual")
        self.assert_home_geometry(self.page.locator("#post-101"))
        for post_id in range(102, 108):
            self.action("Next")
            self.focused(post_id)
            self.assert_home_geometry(self.page.locator(f"#post-{post_id}"))

        composer = self.page.get_by_role("textbox", name="¿Qué está pasando?")
        composer.fill("Borrador")
        expect(composer).to_have_text("Borrador")
        self.page.locator("#composer [contenteditable]").evaluate("node => node.style.minHeight = '120px'")
        self.page.wait_for_function("""() => {
            const post = document.querySelector("[data-focusdeck-focused='true']");
            return post.getBoundingClientRect().top >= document.querySelector("#composer").getBoundingClientRect().bottom;
        }""")
        self.assert_home_geometry(self.page.locator("#post-107"))
        self.capture_home("x-home-virtual-feed")
        self.assertEqual(self.page.evaluate("window.scrollY"), 0)
        self.assertEqual(self.audit(), [])

    def test_following_switch_recovers_when_its_native_cards_replace_the_feed(self):
        self.start("?switchFeed")
        self.action("Next")
        self.focused(102)
        self.page.get_by_role("tab", name="Following").click()
        self.focused(201)
        self.action("Next")
        self.focused(202)
        self.assertEqual(self.audit(), [])

    def test_missing_tabs_icons_and_rails_preserve_one_reader_and_the_daily_cap(self):
        self.settings(sharedDailyLimit=2)
        self.page.goto(FEED)
        self.page.evaluate("""() => {
            document.querySelector('#feed-header').remove();
            document.querySelector('aside').remove();
            document.querySelector('[data-testid=primaryColumn]').removeAttribute('data-testid');
            for (const card of document.querySelectorAll('#feed article')) {
                card.removeAttribute('data-testid');
                card.querySelectorAll('svg').forEach(icon => icon.remove());
                const wrap = document.createElement('section');
                card.replaceWith(wrap);
                wrap.append(card);
            }
            const card = document.querySelector('#post-101');
            for (const action of ['like','bookmark','caret']) {
                const button = card.querySelector('[data-testid=' + action + ']');
                button.after(button.cloneNode(true));
            }
        }""")
        self.overlay.get_by_role("button", name="Start 2-post session").click()
        self.focused(101)
        expect(self.page.locator("#post-102")).to_be_hidden()
        self.action("Like")
        expect(self.overlay.get_by_text("Like button is unavailable", exact=False)).to_be_visible()
        self.action("Dislike")
        expect(self.overlay.get_by_text("Unable to locate the post menu.", exact=True)).to_be_visible()
        expect(self.page.locator('[data-action=bookmark]')).to_be_disabled()
        self.action("Next")
        self.focused(102)
        expect(self.page.locator("#post-101")).to_be_hidden()
        self.action("Next")
        expect(self.page.locator("[data-metric=daily]")).to_have_text("2 / 2")
        expect(self.page.locator("#post-103")).to_have_attribute("data-focusdeck-post-limit-blocked", "true")
        self.assertEqual(self.audit(), [])

    def test_ambiguous_home_recovers_on_hydration_and_rechecks_recycled_row(self):
        self.page.goto(FEED)
        self.page.evaluate("""() => {
            document.getElementById('composer').hidden = true;
            const tabs = document.querySelector('[role=tablist]');
            tabs.removeAttribute('aria-label');
            tabs.children[0].innerHTML = '<span hidden>Following</span>Discover';
            tabs.children[1].textContent = 'Subscriptions';
            tabs.insertAdjacentHTML('beforeend', '<button role="tab" hidden aria-selected="true">Following</button>');
            document.querySelectorAll('#feed article:not(#post-101)').forEach(card => card.remove());
        }""")
        self.overlay.get_by_role("button", name="Start 10-post session").click()
        retry = self.overlay.get_by_role("button", name="Retry")
        expect(retry).to_be_visible()
        retry.click()
        expect(self.page.locator("#post-101")).to_be_hidden()
        expect(self.page.locator("[data-metric=daily]")).to_have_text("0 / 20")
        self.page.evaluate("document.getElementById('composer').hidden = false")
        self.focused(101)
        expect(retry).to_have_count(0)
        card = self.page.locator("#post-101")
        card.evaluate("""card => {
            card.querySelector('time').parentElement.remove();
            card.querySelector('[href$="/analytics"]').remove();
        }""")
        expect(retry).to_be_visible()
        expect(card).to_be_hidden()
        expect(self.page.locator("[data-metric=daily]")).to_have_text("1 / 20")
        card.evaluate("""card => {
            card.id = 'post-999';
            card.insertAdjacentHTML('afterbegin','<a href="/founder/status/999"><time>Now</time></a>');
        }""")
        self.focused(999)
        expect(retry).to_have_count(0)
        expect(self.page.locator("[data-metric=daily]")).to_have_text("2 / 20")
        self.assertEqual(self.audit(), [])

    def test_live_check_finishes_a_conversation_before_expecting_another_charge(self):
        self.start("?conversation&frame")
        assert_home_contract(self.page)
        check_next(self.page)
        self.focused(103)
        assert_home_contract(self.page)
        self.assertEqual(self.audit(), [])

    def test_connected_replies_use_one_count_and_require_each_decision(self):
        self.start("?conversation&frame&three")
        label = self.page.locator("[data-guardrail-conversation-label]")
        expect(label).to_have_text("Post 1 of 3")
        expect(self.page.locator("#post-102")).to_be_visible()
        expect(self.page.locator("#post-104")).to_be_hidden()
        self.like(101)
        self.focused(102)
        expect(label).to_have_text("Post 2 of 3")
        expect(self.page.locator("#post-101")).to_be_visible()
        expect(self.page.locator("[data-metric=session]")).to_have_text("1 / 10")
        self.action("Next")
        self.focused(103)
        expect(label).to_have_text("Post 3 of 3")
        expect(self.page.locator("[data-metric=daily]")).to_have_text("1 / 20")
        self.action("Dislike")
        self.focused(104)
        expect(label).to_be_hidden()
        expect(self.page.locator("#post-101")).to_be_hidden()
        expect(self.page.locator("#post-102")).to_be_hidden()
        expect(self.page.locator("[data-metric=daily]")).to_have_text("2 / 20")
        self.assertEqual(self.audit(), ["like:101", "not-interested:103"])

    def test_rejecting_parent_leaves_reply_actionable_at_the_daily_cap(self):
        self.settings(sharedDailyLimit=1)
        self.start("?conversation&frame", post_count=1)
        self.action("Dislike")
        expect(self.page.locator("#post-101")).to_have_count(0)
        self.focused(102)
        expect(self.page.locator("[data-metric=daily]")).to_have_text("1 / 1")
        self.like(102)
        expect(self.page.locator("#post-103")).to_have_attribute("data-focusdeck-post-limit-blocked", "true")
        expect(self.page.locator("#post-102")).to_be_visible()
        self.assertEqual(self.audit(), ["not-interested:101", "like:102"])

    def test_tall_conversation_scrolls_to_the_reply_and_survives_reload(self):
        self.start("?conversation&frame&tall")
        expect(self.page.locator("#post-101")).to_be_in_viewport()
        self.action("Next")
        self.focused(102)
        expect(self.page.locator("#post-102")).to_be_in_viewport()
        expect(self.page.locator("[data-metric=session]")).to_have_text("1 / 10")
        self.page.wait_for_timeout(400)
        self.page.reload()
        self.focused(102)
        expect(self.page.locator("#post-102")).to_be_in_viewport()
        expect(self.page.locator("[data-metric=daily]")).to_have_text("1 / 20")
        self.like(102)
        self.focused(103)
        expect(self.page.locator("[data-metric=daily]")).to_have_text("2 / 20")
        self.assertEqual(self.audit(), ["like:102"])

    def test_next_finishes_both_parts_of_the_last_conversation_at_the_cap(self):
        self.settings(sharedDailyLimit=1)
        self.start("?conversation&frame", post_count=1)
        self.action("Next")
        self.focused(102)
        expect(self.page.locator("#post-101")).to_be_visible()
        self.action("Next")
        expect(self.page.locator("#post-103")).to_have_attribute("data-focusdeck-post-limit-blocked", "true")
        expect(self.page.locator("#post-101")).to_be_visible()
        expect(self.page.locator("#post-102")).to_be_visible()
        expect(self.page.locator("[data-metric=daily]")).to_have_text("1 / 1")
        self.assertEqual(self.audit(), [])

    def test_recycled_conversation_member_stays_hidden_after_the_cap(self):
        self.settings(sharedDailyLimit=1)
        self.start("?conversation&frame", post_count=1)
        self.like(101)
        self.focused(102)
        self.action("Next")
        expect(self.page.locator("#post-103")).to_have_attribute("data-focusdeck-post-limit-blocked", "true")
        parent = self.page.locator("#post-101")
        parent.evaluate("el => el.setAttribute('data-href','/founder/status/900')")
        expect(parent).to_have_attribute("data-focusdeck-post-limit-blocked", "true")
        expect(parent.locator("[data-testid=tweetText]")).to_be_hidden()
        expect(self.page.locator("#post-102")).to_be_visible()
        expect(self.page.locator("[data-metric=daily]")).to_have_text("1 / 1")
        self.assertEqual(self.audit(), ["like:101"])

    def test_next_skips_without_sending_feedback(self):
        self.start()
        self.action("Next")
        self.focused(102)
        self.action("Next")
        self.focused(103)
        self.assertEqual(self.audit(), [])

    def test_native_like_and_localised_feedback_advance_once(self):
        self.start("?frame&spanish")
        self.like(101)
        self.focused(102)
        self.action("Dislike")
        self.focused(103)
        expect(self.page.locator("#post-102")).to_have_count(0)
        self.assertEqual(self.audit(), ["like:101", "not-interested:102"])

    def test_wheel_and_keys_do_not_advance_the_feed(self):
        self.start()
        scroll_before = self.page.evaluate("window.scrollY")
        self.page.mouse.move(850, 450)
        for delta_x, delta_y in [(0, 400), (0, 140), (250, 0), (0, -500)]:
            self.page.mouse.wheel(delta_x, delta_y)
        for key in ["ArrowDown", "ArrowUp", "PageDown", "ArrowRight", "j", "End"]:
            self.page.keyboard.press(key)
        self.page.wait_for_timeout(300)
        self.focused(101)
        expect(self.page.locator("#post-102")).to_be_hidden()
        self.assertEqual(self.page.evaluate("window.scrollY"), scroll_before)
        self.assertEqual(self.audit(), [])

    def test_tall_post_has_room_for_inline_controls_on_a_small_screen(self):
        self.page.set_viewport_size({"width": 900, "height": 660})
        self.start("?spanish&tall")
        post = self.page.locator("#post-101")
        self.capture_home("x-home-tall-post")
        self.assert_home_geometry(post)
        box = post.bounding_box()
        self.page.mouse.move(box["x"] + box["width"] / 2, box["y"] + 50)
        self.page.mouse.wheel(0, 1900)
        self.page.wait_for_timeout(150)
        self.assertGreater(post.evaluate("node => node.scrollTop"), 0)
        self.focused(101)
        expect(self.page.locator("#post-102")).to_be_hidden()
        self.assert_home_geometry(post)
        self.action("Next")
        self.focused(102)

    def test_virtual_reader_reaches_the_end_and_keeps_its_place_when_x_remounts_the_post(self):
        self.page.set_viewport_size({"width": 900, "height": 660})
        self.start("?virtual&tall&clipped")
        post = self.page.locator("#post-101")
        post.focus()
        self.page.keyboard.press("ArrowDown")
        self.page.wait_for_function("document.getElementById('post-101').scrollTop > 0")
        self.page.keyboard.press("End")
        end = post.get_by_text("End of the post")
        expect(end).to_be_in_viewport(ratio=1)
        footer = self.page.locator("[data-focusdeck-home-actions]")
        expect(footer).to_be_in_viewport(ratio=1)
        self.assertTrue(footer.evaluate("element => element.parentElement === document.body"))
        self.page.evaluate("remountCard(101)")
        self.focused(101)
        expect(end).to_be_in_viewport(ratio=1)
        post.evaluate("card => card.parentElement.style.transform = 'translateY(2200px)'")
        expect(end).to_be_in_viewport(ratio=1)
        self.assertEqual(self.page.evaluate("window.scrollY"), 0)
        self.action("Next")
        self.focused(102)
        self.assertEqual(self.page.locator("#post-102").evaluate("card => card.scrollTop"), 0)
        self.assert_home_geometry(self.page.locator("#post-102"))

    def test_reader_remains_reachable_if_the_composer_outgrows_a_short_window(self):
        self.page.set_viewport_size({"width": 900, "height": 450})
        self.start("?tall")
        self.page.locator("#composer [contenteditable]").evaluate("editor => editor.style.minHeight = '330px'")
        expect(self.page.locator("html")).to_have_attribute("data-guardrail-reader-short", "")
        self.page.evaluate("window.scrollTo(0, 270)")
        post = self.page.locator("#post-101")
        expect(post).to_be_in_viewport(ratio=1)
        expect(self.page.locator("[data-focusdeck-home-actions]")).to_be_in_viewport(ratio=1)
        post.focus()
        self.page.keyboard.press("End")
        expect(post.get_by_text("End of the post")).to_be_in_viewport(ratio=1)
        expect(self.page.locator('[data-metric="session"]')).to_have_text("1 / 10")
        expect(self.page.locator("#post-102")).to_be_hidden()

    def test_post_return_waits_for_home_markup_before_charging_a_view(self):
        self.start()
        self.page.get_by_role("navigation", name="Primary").get_by_role("link", name="Profile").click()
        expect(self.page).to_have_url("https://x.com/founder")
        usage = self.page.locator('[data-metric="session"]')
        self.page.evaluate("""() => {
            const feed = document.getElementById('feed');
            feed.replaceChildren();
            insertPost(901);
            history.pushState({}, '', '/home');
        }""")
        expect(self.page).to_have_url("https://x.com/home")
        expect(self.overlay.get_by_role("button", name="Retry")).to_be_visible()
        expect(self.page.locator("#post-901")).to_be_hidden()
        expect(usage).to_have_text("1 / 10")
        self.page.evaluate("completeHomeTransition()")
        self.focused(101)
        expect(usage).to_have_text("1 / 10")

    def test_already_liked_post_advances_without_unliking(self):
        self.start("?liked")
        self.like(101)
        self.focused(102)
        self.assertEqual(self.audit(), [])

    def test_unconfirmed_like_keeps_the_current_post(self):
        self.start("?unconfirmedLike")
        self.like(101)
        expect(self.overlay.get_by_text("X hasn’t confirmed the like.", exact=False)).to_be_visible()
        self.focused(101)
        expect(self.page.locator("#post-102")).to_be_hidden()
        self.assertEqual(self.audit(), ["like:101"])

    def test_missing_feedback_never_picks_another_menu_action(self):
        self.start("?missingFeedback")
        self.action("Dislike")
        expect(self.overlay.get_by_text("X doesn’t offer Not interested", exact=False)).to_be_visible()
        self.focused(101)
        self.assertEqual(self.audit(), [])

    def test_last_daily_post_can_be_voted_on_and_a_reload_honors_the_cap(self):
        self.settings(sharedDailyLimit=2)
        self.start(post_count=2)
        self.like(101)
        self.focused(102)
        expect(self.page.locator("#post-103")).to_be_hidden()
        self.like(102)
        expect(self.page.locator("#post-103")).to_have_attribute("data-focusdeck-post-limit-blocked", "true")
        self.page.keyboard.press("ArrowRight")
        self.assertEqual(self.audit(), ["like:101", "like:102"])
        self.page.reload()
        expect(self.overlay.get_by_role("button", name="Close tab")).to_be_visible()
        expect(self.page.locator("#post-103")).to_be_hidden()

    def test_waiting_for_next_post_does_not_repeat_an_accepted_action(self):
        self.start("?short")
        self.action("Dislike")
        expect(self.overlay.get_by_text("Waiting for another post", exact=False)).to_be_visible()
        self.page.evaluate("insertPost(102)")
        expect(self.page.locator("#post-102")).to_be_hidden()
        self.action("Next")
        self.focused(102)
        self.assertEqual(self.audit(), ["not-interested:101"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
