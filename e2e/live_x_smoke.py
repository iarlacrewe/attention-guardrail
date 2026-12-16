"""Check a candidate ZIP against signed-in X without intercepting its network."""

import argparse
import hashlib
import json
from pathlib import Path
import re
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from playwright.sync_api import expect, sync_playwright


HOME = "https://x.com/home"
FOCUSED = "[data-focusdeck-focused='true']"
NAV = "[data-focusdeck-home-nav] [data-guardrail-nav-item]"
DISTRACTIONS = re.compile(
    r"^(College Football|Trending politics|What.s happening|Qué está pasando|Who to follow|"
    r"A quién seguir|Prueba en Grok Bot|Try Grok Bot)$", re.I
)
EXTRA_CHROME = (
    "[data-testid='sidebarColumn'], [data-testid='whoToFollow'], "
    "[data-testid='SideNav_NewTweet_Button'], [data-testid='GrokDrawer'], "
    "[data-testid='DMDrawer'], [aria-label='Timeline: Trending now']"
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
    if not page.locator("[data-testid='tweetTextarea_0'], [data-slot='composer'] [contenteditable]").filter(visible=True).count():
        errors.append("the Home composer is missing")
    if page.locator(EXTRA_CHROME).filter(visible=True).count() or page.get_by_text(DISTRACTIONS).filter(visible=True).count():
        errors.append("native Home distractions are visible")
    if page.get_by_role("searchbox").filter(visible=True).count():
        errors.append("a native search box is visible on Home")
    tabs = page.locator("[role='tab'], [data-slot='xds-tabs-trigger']").filter(visible=True)
    if [label.strip().lower() for label in tabs.all_inner_texts()] not in (
        ["for you", "following"], ["para ti", "siguiendo"]
    ):
        errors.append("Home must show only For you and Following")
    icons = page.locator(f":is({NAV}) svg").filter(visible=True)
    boxes = [icon.bounding_box() for icon in icons.all()]
    if len(boxes) != 3 or any(not b or b["width"] <= 0 or b["height"] <= 0 for b in boxes):
        errors.append("Search, Settings and Profile must each show an icon")
    elif any(
        max(b[axis] for b in boxes) - min(b[axis] for b in boxes) > 1 for axis in ("x", "width", "height")
    ):
        errors.append("sidebar icons have inconsistent dimensions or alignment")
    assert not errors, "; ".join(errors)


def check_next(page):
    controls = page.get_by_role("group", name="Post actions", exact=True)
    metric = page.locator("[data-guardrail-usage] [data-metric='session']")
    expect(metric).to_have_text(re.compile(r"^1\s*/"))
    post = page.locator(FOCUSED)
    before = post.evaluate("(el) => el.getAttribute('data-href') || el.querySelector('a[href*=\"/status/\"]')?.href")
    assert before, "The first post has no identifiable permalink"
    for label in ("Repost", "Like", "Dislike", "Bookmark", "Next"):
        expect(controls.get_by_role("button", name=label, exact=True)).to_be_in_viewport()
    controls.get_by_role("button", name="Next", exact=True).click()
    expect(metric).to_have_text(re.compile(r"^2\s*/"))
    after = post.evaluate("(el) => el.getAttribute('data-href') || el.querySelector('a[href*=\"/status/\"]')?.href")
    assert after and after != before, "Next did not advance to a different post"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("zip", type=Path, help="The inner extension ZIP from the GitHub candidate artifact")
    parser.add_argument("--run-id", required=True, type=int, help="The GitHub candidate workflow run ID")
    parser.add_argument("--output", required=True, type=Path, help="A fresh private directory for screenshots and receipt")
    parser.add_argument("--profile", type=Path, help="Dedicated local test profile to retain the X login")
    parser.add_argument("--non-interactive", action="store_true", help="Use an already signed-in test profile")
    args = parser.parse_args()
    if args.non_interactive and not args.profile:
        parser.error("--non-interactive requires a dedicated --profile")
    args.output.mkdir(mode=0o700, parents=True, exist_ok=False)
    digest = hashlib.sha256(args.zip.read_bytes()).hexdigest()
    with TemporaryDirectory(prefix="attention-guardrail-live-") as temp:
        root = Path(temp)
        extension = root / "extension"
        with ZipFile(args.zip) as archive:
            archive.extractall(extension)
        manifest = json.loads((extension / "manifest.json").read_text())
        assert manifest["name"] == "Attention Guardrail" and manifest["manifest_version"] == 3
        with sync_playwright() as playwright:
            context = playwright.chromium.launch_persistent_context(
                args.profile or root / "profile", channel="chromium", headless=False, viewport={"width": 1440, "height": 900},
                ignore_default_args=["--disable-extensions"],
                args=[f"--disable-extensions-except={extension}", f"--load-extension={extension}"],
            )
            try:
                page = context.pages[0]
                page.set_default_timeout(15000)
                page.goto(HOME)
                if not args.non_interactive:
                    input("Sign in to X in the opened browser, open For you, then press Enter here. ")
                expect(page).to_have_url(re.compile(r"^https://x\.com/home(?:[?#].*)?$"))
                prompt = page.locator("#focusdeck-overlay-host").get_by_role("button", name="Start 10-post session")
                prompt.click()
                expect(page.locator(FOCUSED)).to_be_visible()
                assert_home_contract(page)
                page.screenshot(path=args.output / "first-post.png")
                start_scroll = page.evaluate("window.scrollY")
                page.mouse.move(20, 500)
                page.mouse.wheel(0, 550)
                page.evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))")
                expect(page.locator(FOCUSED)).to_be_in_viewport()
                assert page.evaluate("window.scrollY") == start_scroll, "Home page scrolled outside the reader"
                check_next(page)
                assert_home_contract(page)
                page.screenshot(path=args.output / "next-post.png")
            except Exception:
                page.screenshot(path=args.output / "failure.png")
                raise
            finally:
                context.close()
    receipt = {"candidate_run": args.run_id, "sha256": digest, "check": "signed-in-x-home-v1", "result": "passed"}
    (args.output / "receipt.json").write_text(json.dumps(receipt) + "\n")
    print(json.dumps(receipt))


if __name__ == "__main__":
    main()
