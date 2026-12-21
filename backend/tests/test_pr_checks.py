"""The PR pipeline checks only what a pull request changed."""

import importlib.util
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
_spec = importlib.util.spec_from_file_location("pr_checks", ROOT / "scripts" / "pr_checks.py")
pr_checks = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(pr_checks)

# test file -> nova modules it reaches, directly or through other imports
REACH = {
    "tests/test_a.py": {"nova", "nova.agents", "nova.agents.service", "nova.settings"},
    "tests/test_b.py": {"nova", "nova.tools", "nova.tools.web", "nova.settings"},
    "tests/test_no_imports.py": set(),
}


def test_diff_gives_the_added_and_edited_line_numbers():
    diff = (
        "diff --git a/nova/x.py b/nova/x.py\n"
        "--- a/nova/x.py\n+++ b/nova/x.py\n"
        "@@ -3 +3,2 @@\n-old\n+new\n+new\n"
        "@@ -20,2 +21,0 @@\n-gone\n-gone\n"
        "diff --git a/nova/dead.py b/nova/dead.py\n"
        "--- a/nova/dead.py\n+++ /dev/null\n"
        "@@ -1 +0,0 @@\n-x\n"
    )
    assert pr_checks.parse_diff(diff) == {"nova/x.py": [3, 4], "nova/dead.py": []}


def test_a_changed_module_selects_only_the_tests_that_reach_it():
    assert pr_checks.select_tests(["nova/tools/web.py"], REACH) == [
        "tests/test_b.py",
        "tests/test_no_imports.py",
    ]


def test_a_shared_module_selects_every_test_that_reaches_it():
    assert pr_checks.select_tests(["nova/settings.py"], REACH) == sorted(REACH)


def test_a_changed_test_runs_itself():
    assert pr_checks.select_tests(["tests/test_a.py"], REACH) == [
        "tests/test_a.py",
        "tests/test_no_imports.py",
    ]


def test_documentation_only_runs_nothing():
    assert pr_checks.select_tests(["README.md", "docs/guide.md"], REACH) == []


def test_dependency_or_unknown_changes_run_everything():
    for path in ("requirements.txt", "Dockerfile", "nova/prompts/system.txt", "main.py"):
        assert pr_checks.select_tests([path], REACH) == sorted(REACH), path


def test_a_deleted_module_runs_everything():
    assert pr_checks.select_tests(["nova/agents/gone.py"], REACH) == sorted(REACH)


def test_lint_findings_outside_the_changed_lines_are_ignored():
    findings = [
        {"filename": "nova/x.py", "location": {"row": 3}, "code": "F401"},
        {"filename": "nova/x.py", "location": {"row": 90}, "code": "F401"},
    ]
    assert pr_checks.on_changed_lines(findings, {"nova/x.py": [3, 4]}) == findings[:1]
