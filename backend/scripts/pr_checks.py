#!/usr/bin/env python3
"""Check only what a pull request changed.

    python scripts/pr_checks.py changes --base HEAD^1 --out changes.json
    python scripts/pr_checks.py run --changes changes.json

`changes` needs only git. `run` needs requirements-dev.txt installed and does:
  1. compile the changed Python files
  2. lint them, reporting only problems on changed lines
  3. check the dependency rules (whole package, takes about a second)
  4. run the tests that import a changed module, directly or indirectly

To try it locally before pushing:
    python scripts/pr_checks.py run --base origin/main
"""

from __future__ import annotations

import argparse
import ast
import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LINT_RULES = "E4,E7,E9,F,B"
LINT_IGNORE = "B008"  # FastAPI uses Depends() in argument defaults
DOC_SUFFIXES = (".md", ".rst")


def parse_diff(diff: str) -> dict[str, list[int]]:
    """Map each changed file to its added or edited line numbers."""
    changes: dict[str, list[int]] = {}
    old_path = current = None
    for line in diff.splitlines():
        if line.startswith("--- "):
            old_path = line[4:].removeprefix("a/")
        elif line.startswith("+++ "):
            new_path = line[4:]
            current = old_path if new_path == "/dev/null" else new_path.removeprefix("b/")
            changes.setdefault(current, [])
        elif current and (hunk := re.match(r"@@ -\S+ \+(\d+)(?:,(\d+))? @@", line)):
            start, count = int(hunk[1]), int(hunk[2] or 1)
            changes[current].extend(range(start, start + count))
    return changes


def git_changes(base: str) -> dict[str, list[int]]:
    def git(*args: str) -> str:
        return subprocess.run(
            ["git", "-c", "core.quotepath=off", *args],
            cwd=ROOT, check=True, capture_output=True, text=True, encoding="utf-8",
        ).stdout

    changes = parse_diff(git("diff", "-U0", "--no-renames", base))
    # Empty and binary files have no hunks, so take the file list separately.
    for path in git("diff", "--name-only", "--no-renames", base).splitlines():
        changes.setdefault(path, [])
    return changes


def select_tests(changed: list[str], reach: dict[str, set[str]]) -> list[str]:
    """Pick the test files affected by the changed paths.

    When in doubt, run everything: a needless test costs minutes, a skipped
    one can let a broken change into production.
    """
    every = sorted(reach)
    modules: set[str] = set()
    selected: set[str] = set()
    for path in changed:
        if path.endswith(DOC_SUFFIXES):
            continue
        if path in reach:
            selected.add(path)
        elif path.startswith("nova/") and path.endswith(".py"):
            module = path[:-3].replace("/", ".").removesuffix(".__init__")
            if not any(module in reached for reached in reach.values()):
                return every  # deleted, new and unused, or loaded by name
            modules.add(module)
        else:
            return every
    if not selected and not modules:
        return []
    # Tests with no nova imports read files directly, so they always run.
    selected.update(t for t, reached in reach.items() if not reached or reached & modules)
    return sorted(selected)


def test_reach() -> dict[str, set[str]]:
    """For every test file, the nova modules it imports, directly or indirectly."""
    import grimp

    sys.path.insert(0, str(ROOT))
    graph = grimp.build_graph("nova", cache_dir=None)
    known = graph.modules
    reach: dict[str, set[str]] = {}
    for test in sorted((ROOT / "tests").glob("test_*.py")):
        names: set[str] = set()
        for node in ast.walk(ast.parse(test.read_text(encoding="utf-8-sig"))):
            if isinstance(node, ast.Import):
                names.update(alias.name for alias in node.names)
            elif isinstance(node, ast.ImportFrom) and node.module:
                names.add(node.module)
                names.update(f"{node.module}.{alias.name}" for alias in node.names)
            elif isinstance(node, ast.Constant) and isinstance(node.value, str):
                if node.value.startswith("nova."):  # patch("nova.x.y.name")
                    names.add(node.value)
                    names.add(node.value.rsplit(".", 1)[0])
        if "main" in names:
            names.update(known)  # the app entry point reaches everything
        reached = names & known
        for module in list(reached):
            reached |= graph.find_upstream_modules(module)
        for module in list(reached):
            parts = module.split(".")
            reached.update(".".join(parts[:i]) for i in range(1, len(parts)))
        reach[test.relative_to(ROOT).as_posix()] = reached
    return reach


def on_changed_lines(findings: list[dict], changes: dict[str, list[int]]) -> list[dict]:
    lines = {path: set(numbers) for path, numbers in changes.items()}
    kept = []
    for finding in findings:
        path = Path(finding["filename"])
        if path.is_absolute():
            path = path.relative_to(ROOT)
        if finding["location"]["row"] in lines.get(path.as_posix(), set()):
            kept.append(finding)
    return kept


def lint(files: list[str], changes: dict[str, list[int]]) -> bool:
    result = subprocess.run(
        [sys.executable, "-m", "ruff", "check", "--no-cache", "--select", LINT_RULES,
         "--ignore", LINT_IGNORE, "--output-format", "json", *files],
        cwd=ROOT, capture_output=True, text=True, encoding="utf-8",
    )
    if result.returncode not in (0, 1):
        print(result.stderr)
        return False
    problems = on_changed_lines(json.loads(result.stdout or "[]"), changes)
    for item in problems:
        print(f"{item['filename']}:{item['location']['row']}: {item['code']} {item['message']}")
    return not problems


def run_checks(changes: dict[str, list[int]]) -> int:
    print(f"Changed files ({len(changes)}):", *sorted(changes), sep="\n  ")
    python_files = sorted(p for p in changes if p.endswith(".py") and (ROOT / p).is_file())
    failed = []

    for path in python_files:
        try:
            compile((ROOT / path).read_bytes(), path, "exec")
        except SyntaxError as exc:
            print(f"{path}:{exc.lineno}: {exc.msg}")
            failed.append("compile")

    if python_files:
        print("\n== Lint (changed lines) ==", flush=True)
        if not lint(python_files, changes):
            failed.append("lint")

    if any(p.startswith("nova/") or p == ".importlinter" for p in changes):
        print("\n== Dependency rules ==", flush=True)
        linter = "from importlinter.cli import lint_imports_command as run; run()"
        if subprocess.run([sys.executable, "-c", linter], cwd=ROOT).returncode:
            failed.append("dependency rules")

    reach = test_reach()
    tests = select_tests(sorted(changes), reach)
    print(f"\n== Tests: {len(tests)} of {len(reach)} files ==", flush=True)
    if tests:
        command = [sys.executable, "-m", "pytest", "-q", "-p", "no:cacheprovider", *tests]
        if subprocess.run(command, cwd=ROOT).returncode:
            failed.append("tests")

    if failed:
        print("\nFAILED: " + ", ".join(dict.fromkeys(failed)))
        return 1
    print("\nAll checks passed.")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("command", choices=("changes", "run"))
    parser.add_argument("--base", default="origin/main")
    parser.add_argument("--changes", help="file written by the `changes` command")
    parser.add_argument("--out", default="changes.json")
    args = parser.parse_args()

    if args.command == "changes":
        Path(args.out).write_text(json.dumps(git_changes(args.base)), encoding="utf-8")
        return 0
    if args.changes:
        return run_checks(json.loads(Path(args.changes).read_text(encoding="utf-8")))
    return run_checks(git_changes(args.base))


if __name__ == "__main__":
    sys.exit(main())
