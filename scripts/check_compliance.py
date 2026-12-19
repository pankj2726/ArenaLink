#!/usr/bin/env python3
"""Static compliance checks for ArenaLink (gates CG-1, CG-2, CG-3 and CG-6).

Exit status 0 means no violations. Each violation prints one line; exit status 1 otherwise.
"""

import pathlib
import re
import sys

FORBIDDEN_MODULES = ["playwright", "selenium", "puppeteer", "pyautogui", "pyperclip"]
COOKIE_PATTERNS = [
    r"[\"']Cookie[\"']",
    r"[\"']Set-Cookie[\"']",
    r"\bcookie_header\b",
    r"\bsession_cookie\b",
]
ARENA_PATTERN = r"arena\.ai"
TEXT_SUFFIXES = {".py", ".js", ".html", ".css", ".kt", ".java", ".ts", ".sql"}


def scanned_roots(root):
    return [root / "src", root / "dashboard", root / "android"]


def arena_allowed_dirs(root):
    return [
        root / "src" / "arenalink" / "arena",
        root / "android" / "app" / "src" / "main" / "java" / "org" / "arenalink" / "arena",
    ]


def iter_files(root):
    for base in scanned_roots(root):
        if base.exists():
            for path in base.rglob("*"):
                if path.is_file() and path.suffix in TEXT_SUFFIXES:
                    yield path


def check(root):
    problems = []
    allowed = arena_allowed_dirs(root)
    for path in iter_files(root):
        text = path.read_text(encoding="utf-8", errors="replace")
        rel = path.relative_to(root)
        for module in FORBIDDEN_MODULES:
            if re.search(rf"^\s*(import|from)\s+{module}\b", text, re.MULTILINE):
                problems.append(f"CG-2 {rel}: imports {module}")
        for pattern in COOKIE_PATTERNS:
            if re.search(pattern, text):
                problems.append(f"CG-6 {rel}: matches {pattern}")
        if re.search(ARENA_PATTERN, text) and not any(d in path.parents for d in allowed):
            problems.append(f"CG-1/CG-3 {rel}: arena.ai used outside the Arena handoff package")
    return problems


def main():
    root = pathlib.Path(__file__).resolve().parents[1]
    problems = check(root)
    for line in problems:
        print(line)
    print(f"{len(problems)} violation(s)")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
