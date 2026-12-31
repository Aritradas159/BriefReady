"""End-to-end Playwright test against live FastAPI backend + Next.js production build.

Prerequisites:
  1. Backend dependencies installed (including playwright + chromium) and backend/.env configured.
  2. Frontend built (`cd frontend && npm run build`).

Usage (from repository root):
    python scripts/e2e_test.py
"""

import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

import httpx
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
BACKEND = ROOT / "backend"
FRONTEND = ROOT / "frontend"

BACKEND_URL = "http://localhost:8000"
FRONTEND_URL = "http://localhost:3000"


def wait_for(url: str, timeout: float = 45.0) -> None:
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            r = httpx.get(url, timeout=2.0)
            if r.status_code < 500:
                return
        except httpx.HTTPError:
            pass
        time.sleep(0.4)
    raise RuntimeError(f"Timed out waiting for {url}")


def main() -> int:
    env = os.environ.copy()
    env["NEXT_PUBLIC_API_URL"] = BACKEND_URL
    npm_bin = shutil.which("npm.cmd") or shutil.which("npm") or "npm"

    be = subprocess.Popen(
        [sys.executable, "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8000"],
        cwd=BACKEND,
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
    )
    fe = subprocess.Popen(
        [npm_bin, "run", "start", "--", "-p", "3000", "-H", "localhost"],
        cwd=FRONTEND,
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
    )

    results: list[tuple[str, bool, str]] = []
    console_errors: list[str] = []
    page_errors: list[str] = []

    try:
        wait_for(f"{BACKEND_URL}/api/health")
        wait_for(FRONTEND_URL)

        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            context = browser.new_context(viewport={"width": 1440, "height": 900})
            page = context.new_page()
            page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
            page.on("pageerror", lambda err: page_errors.append(str(err)))

            page.goto(FRONTEND_URL, wait_until="networkidle")

            # 0. Verify Benchmarks modal opens, displays real counts, and closes on Escape
            page.get_by_role("button", name="Benchmarks", exact=True).click()
            page.wait_for_selector('[role="dialog"]', timeout=5000)
            bench_text = page.locator('[role="dialog"]').inner_text()
            bench_ok = "Raw counts from live Groq + Python verifier runs on 10 unseen requests." in bench_text
            page.keyboard.press("Escape")
            bench_closed = page.locator('[role="dialog"]').count() == 0
            results.append(("Benchmarks modal + Esc close", bench_ok and bench_closed, f"ok={bench_ok}; closed={bench_closed}"))

            # 1. Test all 4 presets (all cached -> fast, zero Groq quota used)
            for label in ["Official Anchor", "Salon Booking", "SaaS / Automation", "Clean Control"]:
                page.get_by_role("button", name=label, exact=True).click()
                with page.expect_response(lambda r: r.url.endswith("/api/analyze") and r.status == 200, timeout=15000):
                    page.get_by_role("button", name="Analyze", exact=True).click()
                page.wait_for_selector("text=Original request", timeout=15000)
                page.wait_for_selector("text=cached", timeout=15000)
                marks_count = page.locator("mark[data-mark-keys]").count()
                if label == "Clean Control":
                    page.get_by_role("tab", name="Brief & Checklist").click()
                    summary = page.locator("text=6/6 confirmed").inner_text(timeout=5000)
                    page.get_by_role("tab", name="Questions").click()
                    no_q = page.locator("text=No open questions").is_visible()
                    ok = ("6/6 confirmed" in summary) and ("0 unclear" in summary) and ("0 missing" in summary) and no_q
                    results.append((f"Preset: {label}", ok, f"{summary}; marks={marks_count}; no_questions={no_q}"))
                    page.get_by_role("tab", name="Findings").click()
                elif label == "Official Anchor":
                    marks_loc = page.locator("mark[data-mark-keys]")
                    mark_texts = marks_loc.all_inner_texts()
                    mark_classes = [marks_loc.nth(i).get_attribute("class") or "" for i in range(marks_loc.count())]
                    confirmed_text = page.locator('section[aria-label="Confirmed findings"]').inner_text()
                    unclear_text = page.locator('section[aria-label="Unclear findings"]').inner_text()
                    missing_text = page.locator('section[aria-label="Missing findings"]').inner_text()
                    missing_btn_cards = page.locator('section[aria-label="Missing findings"] [id^="card-"][role="button"]').count()
                    exact_highlights = mark_texts == ["modern", "website", "quickly"]
                    colors_ok = (
                        len(mark_classes) == 3
                        and "bg-amber-" in mark_classes[0]
                        and "bg-emerald-" in mark_classes[1]
                        and "bg-amber-" in mark_classes[2]
                    )
                    statuses_ok = (
                        "Primary deliverable" in confirmed_text
                        and "“website”" in confirmed_text
                        and "“modern”" in unclear_text
                        and "“quickly”" in unclear_text
                        and "Budget" in missing_text
                        and "Core features" in missing_text
                        and "Content & copy ownership" in missing_text
                        and missing_btn_cards == 0
                    )
                    ok = exact_highlights and colors_ok and statuses_ok
                    results.append((
                        f"Preset: {label}",
                        ok,
                        f"cached=true; marks={mark_texts}; colors_ok={colors_ok}; statuses_ok={statuses_ok}",
                    ))
                else:
                    results.append((f"Preset: {label}", marks_count > 0, f"cached=true; marks={marks_count}"))

            # 1b. Verify TopBar privacy pill, ArrowRight tab nav, and projectType mismatch banner
            privacy_pill = page.locator("text=No server DB • Local draft").is_visible()
            findings_tab = page.locator("#tab-findings")
            findings_tab.focus()
            findings_tab.press("ArrowRight")
            brief_selected = page.locator("#tab-brief").get_attribute("aria-selected") == "true"
            page.locator("#tab-brief").press("ArrowLeft")
            page.get_by_role("radio", name="Automation", exact=True).click()
            type_banner = page.locator("text=Project type changed to Automation").is_visible()
            reply_hidden = page.get_by_role("button", name="Paste Client Reply").count() == 0
            page.get_by_role("radio", name="Website", exact=True).click()
            results.append((
                "UI polish (pill, Arrow tabs, projectType banner)",
                privacy_pill and brief_selected and type_banner and reply_hidden,
                f"pill={privacy_pill}; arrow_tab={brief_selected}; type_banner={type_banner}; reply_hidden={reply_hidden}",
            ))

            # 2. Test card <-> highlight linking & keyboard support on Salon Booking
            page.get_by_role("button", name="Salon Booking", exact=True).click()
            with page.expect_response(lambda r: r.url.endswith("/api/analyze") and r.status == 200, timeout=15000):
                page.get_by_role("button", name="Analyze", exact=True).click()
            page.wait_for_selector("mark[data-mark-keys]", timeout=15000)
            first_mark = page.locator("mark[data-mark-keys]").first
            first_mark.focus()
            first_mark.press("Enter")
            pressed_card = page.locator('[id^="card-"][aria-pressed="true"]').count()
            results.append(("Highlight -> Card keyboard link", pressed_card == 1, f"active_cards={pressed_card}"))

            # 3. Test Gate Test inside Audit Drawer + Escape closes
            page.get_by_role("button", name="Verifier Audit").click()
            page.wait_for_selector('[role="dialog"]', timeout=5000)
            with page.expect_response(lambda r: r.url.endswith("/api/analyze") and r.status == 200, timeout=15000):
                page.get_by_role("button", name="Test the gate", exact=True).click()
            page.wait_for_selector("text=Gate held: the injected claim was downgraded to Missing.", timeout=15000)
            gate_badge = page.locator("text=Injected claim (gate test)").is_visible()
            page.keyboard.press("Escape")
            drawer_closed = page.locator('[role="dialog"]').count() == 0
            results.append(("Gate test + Esc close", gate_badge and drawer_closed, f"badge={gate_badge}; closed={drawer_closed}"))

            # 4. Test Client Reply (live /api/re-review on Salon Booking) + "Your earlier edit" note
            page.get_by_role("tab", name="Brief & Checklist").click()
            page.get_by_role("button", name="Edit Core features", exact=True).click()
            page.get_by_label("Edit text for Core features").fill("My manual draft note")
            page.get_by_role("button", name="Save edit", exact=True).click()
            page.get_by_role("button", name="Paste Client Reply").click()
            reply_text = (
                "Budget is INR 80,000 all-in. Launch date is 20 February 2027. "
                "Payments via Razorpay and WhatsApp booking reminders 24h before. "
                "Manager Anita will send all photos and copy."
            )
            page.locator("#client-reply-input").fill(reply_text)
            with page.expect_response(lambda r: r.url.endswith("/api/re-review") and r.status == 200, timeout=45000):
                page.get_by_role("button", name="Re-review reply", exact=True).click()
            page.wait_for_selector("text=2 documents in session", timeout=15000)
            page.get_by_role("tab", name="Brief & Checklist").click()
            body_text = page.locator("body").inner_text()
            has_reply_change = ("Resolved in Reply 1" in body_text) or ("Changed in Reply 1" in body_text)
            has_earlier_edit = "Your earlier edit: My manual draft note" in body_text
            results.append((
                "Client reply re-review + earlier edit note",
                has_reply_change and has_earlier_edit,
                f"has_change_label={has_reply_change}; earlier_edit={has_earlier_edit}",
            ))

            # 5. Test Print from Questions tab (must show full brief)
            page.get_by_role("tab", name="Questions").click()
            page.emulate_media(media="print")
            print_visible = page.locator("#print-brief").is_visible()
            print_text = page.locator("#print-brief").inner_text() if print_visible else ""
            has_brief_heading = "BriefReady: Website brief" in print_text and "INR 80,000" in print_text
            page.emulate_media(media="screen")
            results.append(("Print from Questions tab", print_visible and has_brief_heading, f"visible={print_visible}; has_content={has_brief_heading}"))

            # 6. Test Emoji message (live /api/analyze, UTF-16 span integrity)
            page.get_by_role("button", name="Reset", exact=True).click()
            emoji_msg = (
                "Hi 👋🏽 team! 🚀 We need a 4-page coffee shop website (Home, Menu, About, Contact) "
                "with online menu ordering. Budget is $3,000 and launch date is 10 May 2027. "
                "Owner Sam 👩‍💻 will provide all photos."
            )
            page.locator("#client-request-input").fill(emoji_msg)
            with page.expect_response(lambda r: r.url.endswith("/api/analyze") and r.status == 200, timeout=45000):
                page.get_by_role("button", name="Analyze", exact=True).click()
            page.wait_for_selector("mark[data-mark-keys]", timeout=15000)
            marks = page.locator("mark[data-mark-keys]").all_inner_texts()
            # Every highlighted text must be an exact substring of emoji_msg with no U+FFFD replacement chars.
            valid_marks = len(marks) > 0 and all((m in emoji_msg and "\ufffd" not in m) for m in marks)
            results.append(("Emoji message UTF-16 spans", valid_marks, f"marks={len(marks)}; sample={marks[:2]}"))

            browser.close()
    finally:
        for proc in (fe, be):
            proc.terminate()
            try:
                proc.wait(timeout=8)
            except subprocess.TimeoutExpired:
                proc.kill()

    print("\n=== E2E RESULTS ===")
    failures = 0
    for name, ok, detail in results:
        status = "PASS" if ok else "FAIL"
        if not ok:
            failures += 1
        print(f"[{status}] {name}: {detail}")
    print(f"Console errors: {len(console_errors)}")
    for e in console_errors:
        print("  CONSOLE ERROR:", e)
    print(f"Page errors: {len(page_errors)}")
    for e in page_errors:
        print("  PAGE ERROR:", e)

    return failures + len(page_errors)


if __name__ == "__main__":
    sys.exit(main())
