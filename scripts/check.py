#!/usr/bin/env python3
"""Run every check the agent must pass before committing: lint, tests, compliance."""

import pathlib
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]

STEPS = [
    [sys.executable, "-m", "ruff", "check", "src", "tests", "scripts"],
    [sys.executable, "-m", "pytest", "-q", "--ignore=tests/firebase"],
    [sys.executable, str(ROOT / "scripts" / "check_compliance.py")],
]

for command in STEPS:
    result = subprocess.run(command, cwd=ROOT)
    if result.returncode != 0:
        print(f"FAILED: {' '.join(command)}")
        sys.exit(result.returncode)

print("all checks passed")
