"""Run the same checks CI runs, before you push.

    python scripts/preflight.py            run the checks
    python scripts/preflight.py --install  make git run them on every push

Checks (the same checks a CI test stage would run):
  1. every nova/ module compiles
  2. import-linter: the architecture rules in .importlinter
  3. pytest: the full test suite

Exit code is non-zero if any check fails, which makes the push stop.
"""

from __future__ import annotations

import os
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def run(title: str, cmd: list[str], env: dict[str, str] | None = None) -> bool:
    print(f"\n=== {title} ===", flush=True)
    started = time.time()
    try:
        result = subprocess.run(cmd, cwd=ROOT, env={**os.environ, **(env or {})})
    except FileNotFoundError:
        print(f"Could not start {cmd[0]}. Install the dev tools first:")
        print("    pip install -r requirements-dev.txt")
        return False
    ok = result.returncode == 0
    print(f"--- {'PASS' if ok else 'FAIL'}: {title} ({time.time() - started:.0f}s)", flush=True)
    return ok


def install_hook() -> int:
    subprocess.run(["git", "config", "core.hooksPath", ".githooks"], cwd=ROOT, check=True)
    print("Done. git will now run scripts/preflight.py before every push.")
    print("To skip it once (emergencies only): git push --no-verify")
    return 0


def main() -> int:
    if "--install" in sys.argv:
        return install_hook()

    py = sys.executable
    checks = [
        ("Modules compile", [py, "-m", "compileall", "-q", "nova", "tests", "main.py", "run.py"], None),
        ("Architecture rules (import-linter)", [py, "-m", "importlinter.cli", "--config", ".importlinter"], None),
        ("Tests (pytest)", [py, "-m", "pytest", "-q", "-p", "no:cacheprovider"], {"APP_ENV": "test"}),
    ]
    failed = [title for title, cmd, env in checks if not run(title, cmd, env)]

    print("\n" + "=" * 40)
    if failed:
        print("PREFLIGHT FAILED: " + ", ".join(failed))
        print("Fix these before pushing. CI will run the same checks.")
        return 1
    print("PREFLIGHT PASSED. Safe to push.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
