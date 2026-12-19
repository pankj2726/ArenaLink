"""Tests for scripts/check_compliance.py (gates CG-1, CG-2, CG-3, CG-6)."""

import importlib.util
import pathlib

ROOT = pathlib.Path(__file__).resolve().parents[1]
_spec = importlib.util.spec_from_file_location(
    "check_compliance", ROOT / "scripts" / "check_compliance.py"
)
checker = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(checker)


def _plant(root, relative, text):
    path = root / relative
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


def test_repository_is_clean():
    assert checker.check(ROOT) == []


def test_browser_automation_import_is_caught(tmp_path):
    _plant(tmp_path, "src/arenalink/bad.py", "import playwright\n")
    assert any(p.startswith("CG-2") for p in checker.check(tmp_path))


def test_cookie_header_is_caught(tmp_path):
    _plant(tmp_path, "src/arenalink/bad.py", 'headers = {"Cookie": "session=1"}\n')
    assert any(p.startswith("CG-6") for p in checker.check(tmp_path))


def test_arena_host_outside_handoff_is_caught(tmp_path):
    _plant(tmp_path, "src/arenalink/providers/bad.py", 'URL = "https://arena.ai/"\n')
    assert any(p.startswith("CG-1/CG-3") for p in checker.check(tmp_path))


def test_arena_host_inside_handoff_is_allowed(tmp_path):
    _plant(tmp_path, "src/arenalink/arena/handoff.py", 'ARENA_URL = "https://arena.ai/"\n')
    assert checker.check(tmp_path) == []
