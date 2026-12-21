"""Filesystem locations shared by the backend.

Every module that needs the repository root imports it from here instead of
counting parent folders from its own location.
"""

from pathlib import Path

BACKEND_ROOT = Path(__file__).resolve().parents[1]
