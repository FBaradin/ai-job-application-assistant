"""Per-application notes: a free-text notes.md kept inside each application folder.

The UI's Notes tab reads and saves it. Saves are refused if the file changed on disk since it was
read (e.g. edited in VS Code meanwhile), so neither copy is lost silently.
"""
from __future__ import annotations

import hashlib
import os
import tempfile
from datetime import datetime
from pathlib import Path

from .data import config

NOTES_FILE = "notes.md"
MAX_CHARS = 1_000_000


def _sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()[:16]


def _folder(name: str) -> Path:
    """The application folder called `name`, directly inside the applications folder; anything else is refused."""
    if not name or name in {".", ".."} or any(c in name for c in "/\\:") or name.startswith("."):
        raise ValueError("Not an application folder.")
    base = config().output_dir.resolve()
    folder = (base / name).resolve()
    if folder.parent != base or not folder.is_dir():
        raise ValueError("Application folder not found.")
    return folder


def _info(path: Path) -> dict:
    raw = path.read_bytes() if path.exists() else b""
    return {"text": raw.decode("utf-8", errors="replace").replace("\r\n", "\n"), "sha": _sha(raw),
            "exists": path.exists(),
            "modified": datetime.fromtimestamp(path.stat().st_mtime).isoformat(timespec="seconds") if path.exists() else ""}


def load(folder: str) -> dict:
    return _info(_folder(folder) / NOTES_FILE)


def save(folder: str, text: str, base_sha: str) -> dict:
    path = _folder(folder) / NOTES_FILE
    current = path.read_bytes() if path.exists() else b""
    if _sha(current) != base_sha:
        return {"ok": False, "conflict": True,
                "message": "These notes were changed somewhere else (another window or program) since you opened them. "
                           "Copy your latest text, then reload the notes."}
    if "\x00" in text or len(text) > MAX_CHARS:
        return {"ok": False, "message": "These notes can't be saved (too long or contain invalid characters)."}
    eol = "\r\n" if b"\r\n" in current or (not current and os.name == "nt") else "\n"
    new = text.replace("\r\n", "\n").replace("\n", eol).encode("utf-8")
    if new == current:
        return {"ok": True, "unchanged": True, **_info(path)}
    if not path.exists() and not text.strip():
        return {"ok": True, "unchanged": True, **_info(path)}   # don't create an empty file
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=f".{NOTES_FILE}.", suffix=".tmp")
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(new)
        os.replace(tmp, path)
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise
    return {"ok": True, **_info(path)}
