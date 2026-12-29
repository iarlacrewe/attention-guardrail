"""Render Store screenshots from synthetic data using the installed extension."""

import argparse
import base64
from pathlib import Path
import sys
from xml.etree import ElementTree

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "e2e"))
from playwright.sync_api import expect
from test_extension import ExtensionTest, FIXTURE


POST = (
    "How many posts do you want to read today?\n\n"
    "On X Home, Aire asks you to choose before you start. Each post stays on screen until you move on."
)


def prepare_home(browser):
    page = browser.page
    source = FIXTURE.read_text().replace('<svg viewBox="0 0 24 24">', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">')
    source = source.replace('M14 5a6 6 0 1 0 0 12 6 6 0 0 0 0-12z', 'M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14M15 15l6 6')
    source = source.replace('<circle cx="12" cy="8" r="4"/>', '<circle cx="12" cy="7" r="4"/><path d="M4 22v-3a8 8 0 0 1 16 0v3z"/>')
    page.route("https://x.com/home?rebuilt&dark", lambda route: route.fulfill(body=source, content_type="text/html"))
    page.goto("https://x.com/home?rebuilt&dark")
    page.add_style_tag(content="""body, textarea, #post-101 [data-testid=tweetText] { font-family: system-ui, sans-serif; }
      main a { color: inherit; text-decoration: none; } textarea { color: inherit; background: transparent; border: 0; width: 100%; font-size: 18px; resize: none; }
      #composer button { border: 0; border-radius: 999px; padding: 8px 18px; font-weight: 600; }
      [role=tab] { color: inherit; } #feed article { border: 0; } #post-101 [data-testid=tweetText] { font-size: 18px; line-height: 1.6; }""")
    page.locator("main textarea").fill("")
    page.locator("main textarea").evaluate("e => e.setAttribute('placeholder', 'What is happening?')")
    page.locator('[data-app-frame-nav] a[href="/settings"] svg').evaluate("el => el.remove()")
    prompt = browser.overlay.get_by_role("button", name="Start 10-post session")
    expect(prompt).to_be_visible()
    return prompt


def prepare_reader(page, prompt_png):
    icon = (ROOT / "dist/chrome/icons/icon-128.png").read_bytes()
    avatar = "data:image/png;base64," + base64.b64encode(icon).decode()
    gear = ElementTree.parse(ROOT / "src/content/assets/x-settings.svg").find("{*}path")
    expect(page.locator('[data-focusdeck-home-nav] a[href="/settings"] svg path')).to_have_attribute("d", gear.get("d"))
    picture = "data:image/png;base64," + base64.b64encode(prompt_png).decode()
    page.add_style_tag(content="""
    #post-101 [data-testid=User-Name] { display:flex; align-items:center; gap:11px; font-size:15px; line-height:20px; }
    #post-101 [data-testid=User-Name] img, #composer img { width:42px; height:42px; object-fit:cover; border-radius:50%; }
    #post-101 [data-testid=User-Name] span { color:#71767b; display:block; }
    #post-101 [data-testid=User-Name]+a { display:none; }
    #post-101 [data-testid=tweetText] { margin:14px 0 0; line-height:1.36; font-size:18px; white-space:pre-line; }
    #post-101 .attached { background:#a5b8a7; border-radius:16px; height:272px; margin-top:15px; display:grid;place-items:center; overflow:hidden; }
    #post-101 .attached img { height:236px; border-radius:6px; box-shadow:0px 10px 24px #18252242; }
    #composer { position:relative; border-color:#2f3336; padding-left:72px; }
    #composer img { position:absolute; top:12px; left:16px; }
    #composer textarea { box-sizing:border-box; padding:6px 0; height:48px; font-size:20px; }
    #composer button { background:#eff3f4; color:black; opacity:.65; }
    #feed-switcher { border-bottom:1px solid #2f3336; }
    #feed-switcher [role=tab] { font-size:15px; min-height:50px; font-weight:600; color:#71767b; }
    #feed-switcher [aria-selected=true] { border:0; color:#e7e9ea; position:relative; }
    #feed-switcher [aria-selected=true]::after { content:''; position:absolute; inset:auto calc(50% - 28px) 0; height:4px; background:#1d9bf0; border-radius:4px; }
    """)
    page.evaluate("""async ([portrait, prompt, message]) => {
      document.activeElement?.blur();
      const article = document.querySelector('#post-101');
      const user = article.querySelector('[data-testid=User-Name]');
      user.innerHTML = '<img alt=""><div><strong>Aire</strong><span>@example</span></div>';
      const avatar = user.querySelector('img');
      avatar.src = portrait;
      document.querySelector('#composer').prepend(avatar.cloneNode());
      const text = article.querySelector('[data-testid=tweetText]');
      text.textContent = message;
      const media = document.createElement('div');
      media.className = 'attached';
      const pic = new Image();
      pic.src = prompt;
      media.append(pic);
      text.after(media);
      await Promise.all([avatar.decode(), pic.decode(), document.fonts.ready]);
    }""", [avatar, picture, POST])
    expect(page.locator("#post-101 [data-testid=User-Name] span")).to_have_text("@example")
    expect(page.locator("#post-101 [data-testid=User-Name] img")).to_have_attribute("src", avatar)
    expect(page.locator("#post-101 [data-testid=tweetText]")).to_have_text(POST)
    # Freeze just the example labels while the extension continues sampling real time.
    for metric, label in (("visit", "0m 12s"), ("week", "4m 38s")):
        field = page.locator(f'[data-metric="{metric}"]')
        field.evaluate("(el, text) => { const copy = el.cloneNode(); copy.textContent = text; el.replaceWith(copy); }", label)
        expect(field).to_have_text(label)
    page.mouse.move(1, 1)


def render_promotions(page, output):
    output.mkdir(exist_ok=True)
    page.set_viewport_size({"width": 1440, "height": 1600})
    page.goto((ROOT / "store-assets/promotional/artboard.html").as_uri())
    page.evaluate("Promise.all(Array.from(document.images, image => image.decode()))")
    for name in ("small", "wide", "share"):
        tile = page.locator(f"#{name}")
        expect(tile.locator("p")).to_have_text("Intentional browsing")
        tile.screenshot(path=output / f"{name}.png")


def render(output):
    output.mkdir(parents=True, exist_ok=True)
    ExtensionTest.setUpClass()
    browser = ExtensionTest("test_next_skips_without_sending_feedback")
    try:
        browser.setUp()
        page = browser.page
        page.set_viewport_size({"width": 1280, "height": 800})
        prompt = prepare_home(browser)
        prompt_png = browser.overlay.locator(".fd-session-gate").screenshot(animations="disabled")
        page.screenshot(path=output / "session-boundary.png", animations="disabled")
        prompt.click()
        browser.focused(101)
        prepare_reader(page, prompt_png)
        page.screenshot(path=output / "focused-reader.png", animations="disabled")
        page.goto(browser.extension_url + "/settings/settings.html")
        expect(page.locator("#usageSummary")).to_contain_text("viewed today")
        expect(page.get_by_role("img", name="Aire")).to_be_visible()
        page.evaluate("""async () => {
          const rows = {};
          const start = Date.now();
          const timezoneOffset = new Date(start).getTimezoneOffset();
          for (const [domain, seconds] of [["github.com", 2250], ["wikipedia.org", 1340], ["x.com", 278]]) {
            rows[domain] = { start, timezoneOffset, domain, activeMs: seconds * 1000, blockedAttempts: 0 };
          }
          await chrome.storage.local.set({ "guardrail:activity": { rows } });
        }""")
        expect(page.locator("#screenTimeTotal")).to_have_text("1h 4m 28s")
        page.screenshot(path=output / "private-settings.png", animations="disabled")
        page.goto(browser.extension_url + "/blocked/blocked.html?domain=example.org")
        expect(page.get_by_role("heading", name="example.org is blocked")).to_be_visible()
        page.screenshot(path=output / "website-boundary.png", animations="disabled")
        render_promotions(page, output / "promotional")
    finally:
        browser.doCleanups()
        ExtensionTest.doClassCleanups()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=ROOT / "store-assets")
    render(parser.parse_args().output)
