#!/usr/bin/env python3
"""Packages ShortsBlocker into a clean Chrome Web Store upload zip.

Includes only runtime extension files (manifest.json, icons/, src/, LICENSE.md)
so test files, store assets, and repository docs are never uploaded to the
Chrome Web Store.
"""

from __future__ import annotations

import json
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
INCLUDE_FILES = ("manifest.json", "LICENSE.md")
INCLUDE_DIRS = ("icons", "src")


def build_package() -> Path:
    """Creates dist/shortsblocker-v<version>.zip containing only runtime assets."""
    manifest = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))
    version = manifest.get("version", "0.0.0")

    dist_dir = ROOT / "dist"
    dist_dir.mkdir(parents=True, exist_ok=True)
    zip_path = dist_dir / f"shortsblocker-v{version}.zip"

    files_to_pack: list[Path] = []
    for rel in INCLUDE_FILES:
        path = ROOT / rel
        if path.is_file():
            files_to_pack.append(path)
    for rel_dir in INCLUDE_DIRS:
        dir_path = ROOT / rel_dir
        if dir_path.is_dir():
            files_to_pack.extend(
                sorted(p for p in dir_path.rglob("*") if p.is_file())
            )

    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for file_path in files_to_pack:
            arcname = file_path.relative_to(ROOT).as_posix()
            zf.write(file_path, arcname)

    return zip_path


def main() -> int:
    """Builds the Chrome Web Store package and lists its contents."""
    zip_path = build_package()
    with zipfile.ZipFile(zip_path, "r") as zf:
        entries = zf.namelist()
    print(f"Created {zip_path.relative_to(ROOT)} ({zip_path.stat().st_size} bytes, {len(entries)} files):")
    for name in entries:
        print(f"  - {name}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
