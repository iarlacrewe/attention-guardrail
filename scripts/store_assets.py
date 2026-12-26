"""Render Store screenshots from synthetic data using the installed extension."""

import argparse
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "e2e"))
from playwright.sync_api import expect
from test_extension import ExtensionTest, FIXTURE


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=ROOT / "store-assets")
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    ExtensionTest.setUpClass()
    browser = ExtensionTest("test_next_skips_without_sending_feedback")
    try:
        browser.setUp()
        page = browser.page
        page.set_viewport_size({"width": 1280, "height": 800})
        source = FIXTURE.read_text().replace('<svg viewBox="0 0 24 24">', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">')
        source = source.replace('M14 5a6 6 0 1 0 0 12 6 6 0 0 0 0-12z', 'M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14M15 15l6 6')
        source = source.replace('M4 5h16v14H4z', 'M9 3h6l1 3 3 1 2 5-2 5-3 1-1 3H9l-1-3-3-1-2-5 2-5 3-1z')
        source = source.replace('<circle cx="12" cy="8" r="4"/>', '<circle cx="12" cy="7" r="4"/><path d="M4 22v-3a8 8 0 0 1 16 0v3z"/>')
        page.route("https://x.com/home?rebuilt&dark", lambda route: route.fulfill(body=source, content_type="text/html"))
        page.goto("https://x.com/home?rebuilt&dark")
        page.add_style_tag(content="""body, textarea, #post-101 [data-testid=tweetText] { font-family: system-ui, sans-serif; }
          main a { color: inherit; text-decoration: none; } textarea { color: inherit; background: transparent; border: 0; width: 100%; font-size: 18px; resize: none; }
          #composer button { border: 0; border-radius: 999px; padding: 8px 18px; font-weight: 600; }
          [role=tab] { color: inherit; } #feed article { border: 0; } #post-101 [data-testid=tweetText] { font-size: 18px; line-height: 1.6; }""")
        page.locator("main textarea").fill("")
        page.locator("main textarea").evaluate("e => e.setAttribute('placeholder', 'What is happening?')")
        prompt = browser.overlay.get_by_role("button", name="Start 10-post session")
        expect(prompt).to_be_visible()
        page.screenshot(path=args.output / "session-boundary.png", animations="disabled")
        prompt.click()
        browser.focused(101)
        page.locator("#post-101 [data-testid=tweetText]").evaluate("e => { e.textContent = 'A little room for your attention.\\n\\nRead one post. Choose what comes next. Stop when you reach the boundary you set.'; e.style.whiteSpace = 'pre-line'; }")
        page.screenshot(path=args.output / "focused-reader.png", animations="disabled")
        page.goto(browser.extension_url + "/settings/settings.html")
        expect(page.locator("#usageSummary")).to_contain_text("viewed today")
        expect(page.get_by_role("img", name="Attention Guardrail")).to_be_visible()
        page.evaluate("""async () => {
          const rows = {};
          const start = Date.now();
          const timezoneOffset = new Date(start).getTimezoneOffset();
          for (const [domain, seconds] of [["github.com", 2250], ["wikipedia.org", 1340], ["x.com", 660]]) {
            rows[domain] = { start, timezoneOffset, domain, activeMs: seconds * 1000, blockedAttempts: 0 };
          }
          await chrome.storage.local.set({ "guardrail:activity": { rows } });
        }""")
        expect(page.locator("#screenTimeTotal")).to_have_text("1h 10m 50s")
        page.screenshot(path=args.output / "private-settings.png", animations="disabled")
        page.goto(browser.extension_url + "/blocked/blocked.html?domain=example.org")
        expect(page.get_by_role("heading", name="example.org is blocked")).to_be_visible()
        page.screenshot(path=args.output / "website-boundary.png", animations="disabled")
    finally:
        browser.doCleanups()
        ExtensionTest.doClassCleanups()


if __name__ == "__main__":
    main()
