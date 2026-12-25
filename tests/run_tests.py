#!/usr/bin/env python3
"""Automated verification suite for ShortsBlocker Chrome Extension.

Validates manifest.json integrity, verifies all JS files parse cleanly, and
runs the DOM/CSS/unit test suite inside an isolated temporary headless Chrome
profile (never touching the user's live browser profile).
"""

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def validate_manifest() -> list[str]:
    """Validates manifest.json schema and checks that all referenced assets exist."""
    errors: list[str] = []
    manifest_path = ROOT / "manifest.json"
    if not manifest_path.is_file():
        return ["manifest.json is missing"]

    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    if manifest.get("manifest_version") != 3:
        errors.append(f"Expected manifest_version 3, got {manifest.get('manifest_version')}")

    for size, rel_path in manifest.get("icons", {}).items():
        if not (ROOT / rel_path).is_file():
            errors.append(f"Missing icon ({size}): {rel_path}")

    popup_path = manifest.get("action", {}).get("default_popup")
    if popup_path and not (ROOT / popup_path).is_file():
        errors.append(f"Missing popup HTML: {popup_path}")

    sw_path = manifest.get("background", {}).get("service_worker")
    if sw_path and not (ROOT / sw_path).is_file():
        errors.append(f"Missing service worker: {sw_path}")

    for idx, cs in enumerate(manifest.get("content_scripts", [])):
        for asset in cs.get("css", []) + cs.get("js", []):
            if not (ROOT / asset).is_file():
                errors.append(f"Missing content_scripts[{idx}] asset: {asset}")

    return errors


def run_chrome_dom_tests() -> dict:
    """Runs tests/test-runner.html in isolated headless Chrome and returns parsed results."""
    runner_url = (ROOT / "tests" / "test-runner.html").as_uri()
    with tempfile.TemporaryDirectory(prefix="shortsblocker-test-chrome-") as tmp_profile:
        cmd = [
            "google-chrome",
            "--headless=new",
            "--no-sandbox",
            "--disable-gpu",
            "--disable-extensions",
            f"--user-data-dir={tmp_profile}",
            "--virtual-time-budget=5000",
            "--dump-dom",
            runner_url,
        ]
        proc = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            timeout=30,
            check=False,
        )
        if proc.returncode != 0:
            raise RuntimeError(
                f"Headless Chrome exited with {proc.returncode}:\n{proc.stderr}"
            )

        match = re.search(
            r'<pre id="test-results">(.*?)</pre>',
            proc.stdout,
            flags=re.DOTALL,
        )
        if not match or not match.group(1).strip():
            raise RuntimeError(
                f"Could not find test results in Chrome DOM output:\n{proc.stdout[:1000]}"
            )
        return json.loads(match.group(1))


def validate_all_js_syntax() -> list[str]:
    """Parses every JS file and CSS rule block under src/ in isolated headless Chrome."""
    js_files = sorted((ROOT / "src").rglob("*.js"))
    payload = [
        {"path": str(p.relative_to(ROOT)), "code": p.read_text(encoding="utf-8")}
        for p in js_files
    ]
    css_text = (ROOT / "src" / "content" / "shorts-blocker.css").read_text(
        encoding="utf-8"
    )
    expected_css_blocks = len(re.findall(r"\{[^}]*\}", css_text))
    html = f"""<!DOCTYPE html>
<html>
<head><style id="blocker-css">{css_text}</style></head>
<body><pre id="syntax-out"></pre>
<script>
const files = {json.dumps(payload)};
const errors = [];
for (const f of files) {{
  try {{
    new Function(f.code);
  }} catch (err) {{
    errors.push(`${{f.path}}: ${{err.message}}`);
  }}
}}
const cssSheet = document.getElementById("blocker-css").sheet;
const parsedRules = cssSheet ? cssSheet.cssRules.length : 0;
if (parsedRules !== {expected_css_blocks}) {{
  errors.push(
    `shorts-blocker.css: expected {expected_css_blocks} parsed CSS rules, got ${{parsedRules}} (invalid selector dropped a rule block)`
  );
}}
document.getElementById("syntax-out").textContent = JSON.stringify(errors);
</script></body></html>"""

    with tempfile.TemporaryDirectory(prefix="shortsblocker-syntax-") as tmp_dir:
        check_html = Path(tmp_dir) / "syntax.html"
        check_html.write_text(html, encoding="utf-8")
        profile_dir = Path(tmp_dir) / "profile"
        proc = subprocess.run(
            [
                "google-chrome",
                "--headless=new",
                "--no-sandbox",
                "--disable-gpu",
                f"--user-data-dir={profile_dir}",
                "--dump-dom",
                check_html.as_uri(),
            ],
            capture_output=True,
            text=True,
            timeout=30,
            check=False,
        )
        match = re.search(
            r'<pre id="syntax-out">(.*?)</pre>',
            proc.stdout,
            flags=re.DOTALL,
        )
        if not match:
            return [f"Syntax check failed to execute: {proc.stderr}"]
        return json.loads(match.group(1))


def validate_no_unload_listeners() -> list[str]:
    """Fails if any source file registers a deprecated unload listener (blocks bfcache)."""
    pattern = re.compile(r"""addEventListener\(\s*["']unload["']|\bonunload\s*=""")
    errors: list[str] = []
    for path in sorted((ROOT / "src").rglob("*.js")):
        for lineno, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
            if pattern.search(line):
                errors.append(f"{path.relative_to(ROOT)}:{lineno}: use pagehide instead of unload")
    return errors


def run_live_youtube_checks() -> list[str]:
    """Captures live YouTube desktop DOM snapshots and verifies our CSS/JS hide Shorts
    without hiding regular videos (requires network access)."""
    css = (ROOT / "src" / "content" / "shorts-blocker.css").read_text(encoding="utf-8")
    js_bundle = "\n".join(
        (ROOT / p).read_text(encoding="utf-8")
        for p in (
            "src/shared/logger.js",
            "src/shared/settings.js",
            "src/content/dom-blocker.js",
        )
    )
    cases = [
        (
            "Home 1000px (collapsed mini-guide)",
            "https://www.youtube.com/",
            1000,
            0,
        ),
        (
            "Search 1440px (guide + mixed search results)",
            "https://www.youtube.com/results?search_query=funny",
            1440,
            1,
        ),
    ]
    errors: list[str] = []

    for label, url, width, min_regular_videos in cases:
        with tempfile.TemporaryDirectory(prefix="shortsblocker-live-") as tmp_dir:
            profile1 = Path(tmp_dir) / "fetch_profile"
            fetch = subprocess.run(
                [
                    "google-chrome",
                    "--headless=new",
                    "--no-sandbox",
                    "--disable-gpu",
                    f"--user-data-dir={profile1}",
                    f"--window-size={width},900",
                    "--virtual-time-budget=12000",
                    "--dump-dom",
                    url,
                ],
                capture_output=True,
                text=True,
                timeout=45,
                check=False,
            )
            if fetch.returncode != 0 or not fetch.stdout:
                errors.append(f"{label}: failed to fetch {url} (rc={fetch.returncode})")
                continue

            dom = re.sub(
                r"<script\b[^>]*>.*?</script>", "", fetch.stdout, flags=re.DOTALL | re.I
            )
            probe = f"""
            <style>{css}</style>
            <script>{js_bundle}
            const blocker = new ShortsBlocker.ShortsDomBlocker({{
              win: window,
              doc: document,
              navigate: () => {{}},
            }});
            blocker.start(ShortsBlocker.DEFAULT_SETTINGS);
            const isVisible = (el) => {{
              for (let cur = el; cur && cur !== document.documentElement; cur = cur.parentElement) {{
                if (getComputedStyle(cur).display === "none") return false;
              }}
              return true;
            }};
            const regularVideos = [...document.querySelectorAll("ytd-video-renderer")]
              .filter((el) => !el.querySelector('a[href*="/shorts/"]'));
            const report = {{
              miniGuideShortsVisible: [...document.querySelectorAll("ytd-mini-guide-entry-renderer")]
                .filter((el) => el.innerHTML.toLowerCase().includes("shorts") && isVisible(el)).length,
              guideShortsVisible: [...document.querySelectorAll("ytd-guide-entry-renderer")]
                .filter((el) => el.innerHTML.toLowerCase().includes("shorts") && isVisible(el)).length,
              shortLinksVisible: [...document.querySelectorAll('a[href*="/shorts/"]')]
                .filter(isVisible).length,
              regularVideosTotal: regularVideos.length,
              regularVideosVisible: regularVideos.filter(isVisible).length,
            }};
            const out = document.createElement("pre");
            out.id = "live-probe-out";
            out.textContent = JSON.stringify(report);
            document.body.appendChild(out);
            </script>
            """
            snap_html = Path(tmp_dir) / "snap.html"
            snap_html.write_text(
                dom.replace("</body>", probe + "</body>"), encoding="utf-8"
            )
            profile2 = Path(tmp_dir) / "eval_profile"
            verify = subprocess.run(
                [
                    "google-chrome",
                    "--headless=new",
                    "--no-sandbox",
                    "--disable-gpu",
                    f"--user-data-dir={profile2}",
                    "--dump-dom",
                    snap_html.as_uri(),
                ],
                capture_output=True,
                text=True,
                timeout=30,
                check=False,
            )
            match = re.search(
                r'<pre id="live-probe-out">(.*?)</pre>',
                verify.stdout,
                flags=re.DOTALL,
            )
            if not match:
                errors.append(f"{label}: failed to evaluate probe")
                continue

            report = json.loads(match.group(1))
            if report["miniGuideShortsVisible"] > 0:
                errors.append(f"{label}: mini-guide Shorts button remained visible")
            if report["guideShortsVisible"] > 0:
                errors.append(f"{label}: sidebar Shorts button remained visible")
            if report["shortLinksVisible"] > 0:
                errors.append(
                    f"{label}: {report['shortLinksVisible']} /shorts/ link(s) remained visible"
                )
            if report["regularVideosTotal"] < min_regular_videos:
                errors.append(
                    f"{label}: expected >= {min_regular_videos} regular videos in fixture, got {report['regularVideosTotal']}"
                )
            if report["regularVideosVisible"] != report["regularVideosTotal"]:
                errors.append(
                    f"{label}: hid {report['regularVideosTotal'] - report['regularVideosVisible']} regular video(s)"
                )
            if not any(e.startswith(label) for e in errors):
                print(f"[PASS] Live check: {label} ({report})")

    return errors


def main() -> int:
    """Executes all verification checks and prints a structured summary."""
    parser = argparse.ArgumentParser(description="Run ShortsBlocker verification suite.")
    parser.add_argument(
        "--live",
        action="store_true",
        help="Also run live YouTube desktop DOM smoke checks (requires internet access).",
    )
    args = parser.parse_args()

    manifest_errors = validate_manifest()
    if manifest_errors:
        print("Manifest validation FAILED:")
        for err in manifest_errors:
            print(f"  - {err}")
        return 1
    print("[PASS] manifest.json and asset references valid")

    syntax_errors = validate_all_js_syntax()
    if syntax_errors:
        print("JS syntax validation FAILED:")
        for err in syntax_errors:
            print(f"  - {err}")
        return 1
    print("[PASS] All src/**/*.js files parsed cleanly in Chromium V8")

    unload_errors = validate_no_unload_listeners()
    if unload_errors:
        print("Deprecated unload listener check FAILED:")
        for err in unload_errors:
            print(f"  - {err}")
        return 1
    print("[PASS] No deprecated unload listeners in src/")

    summary = run_chrome_dom_tests()
    for item in summary["results"]:
        prefix = "[PASS]" if item["status"] == "PASS" else "[FAIL]"
        print(f"{prefix} {item['name']}")
        if item.get("error"):
            print(f"       {item['error']}")

    print(
        f"\nSummary: {summary['passed']}/{summary['total']} passed, "
        f"{summary['failed']} failed"
    )
    if summary["failed"] != 0:
        return 1

    if args.live:
        live_errors = run_live_youtube_checks()
        if live_errors:
            print("\nLive YouTube checks FAILED:")
            for err in live_errors:
                print(f"  - {err}")
            return 1

    return 0


if __name__ == "__main__":
    sys.exit(main())
