"""Read, validate and safely save the master profile (the file named by profile_path in config.yaml).

A save only happens when:
  * the file on disk is unchanged since the editor loaded it (no silent overwrite of other edits),
  * the new text parses and passes the same checks as `python -m jobfit validate`.
The previous version is copied to ui/.backups/ first (git-ignored), the original line endings and
UTF-8 byte-order mark are kept, and the write is atomic (temp file + rename).
"""
from __future__ import annotations

import hashlib
import os
import tempfile
from datetime import date, datetime
from pathlib import Path

import yaml

from jobfit import ROOT
from jobfit.profile import Profile, ProfileError

from .data import config, rel

BACKUPS = ROOT / "ui" / ".backups"
KEEP_BACKUPS = 30
BOM = b"\xef\xbb\xbf"


def _path() -> Path:
    return config().profile_path


def _fmt(path: Path) -> str:
    return {".yaml": "yaml", ".yml": "yaml", ".json": "json", ".md": "markdown"}.get(path.suffix.lower(), "text")


def _sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _jsonable(o):
    if isinstance(o, dict):
        return {str(k): _jsonable(v) for k, v in o.items()}
    if isinstance(o, list):
        return [_jsonable(v) for v in o]
    if isinstance(o, (date, datetime)):
        return o.isoformat()
    return o


def load() -> dict:
    p = _path()
    raw = p.read_bytes()
    text = raw[len(BOM):] if raw.startswith(BOM) else raw
    s = text.decode("utf-8")
    return {"path": rel(p), "format": _fmt(p), "text": s.replace("\r\n", "\n"), "sha": _sha(raw),
            "eol": "crlf" if "\r\n" in s else "lf", "bom": raw.startswith(BOM), "size": len(raw),
            "modified": datetime.fromtimestamp(p.stat().st_mtime).isoformat(timespec="seconds"),
            **validate(s)}


def validate(text: str) -> dict:
    """Run the workflow's own profile checks on unsaved text (through a temporary file)."""
    fd, tmp = tempfile.mkstemp(suffix=_path().suffix or ".yaml")
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="") as f:
            f.write(text)
        prof = Profile.load(Path(tmp))
        data = yaml.safe_load(text) or {}
        return {"valid": True, "message": f"Valid: {prof.full_name or 'profile'} — {len(prof.experience)} role(s), "
                f"{len(prof.education)} education, {len(prof.certifications)} certification(s), "
                f"{len(prof.all_skills)} skills.", "parsed": _jsonable(data)}
    except ProfileError as e:
        return {"valid": False, "message": str(e), "parsed": None}
    except Exception as e:  # noqa: BLE001 - report anything unexpected as invalid, never crash the server
        return {"valid": False, "message": f"Could not check the profile: {e}", "parsed": None}
    finally:
        os.unlink(tmp)


def save(text: str, base_sha: str) -> dict:
    p = _path()
    current = p.read_bytes()
    if _sha(current) != base_sha:
        return {"ok": False, "conflict": True,
                "message": "The file changed on disk since you opened it (another program or Claude edited it). "
                           "Reload to see the new version; your edits are still in the editor."}
    if "\x00" in text:
        return {"ok": False, "message": "The text contains a null character; not saved."}
    check = validate(text)
    if not check["valid"]:
        return {"ok": False, "message": check["message"]}
    old_text = (current[len(BOM):] if current.startswith(BOM) else current).decode("utf-8")
    eol = "\r\n" if "\r\n" in old_text else "\n"
    body = text.replace("\r\n", "\n")
    if eol == "\r\n":
        body = body.replace("\n", "\r\n")
    new = (BOM if current.startswith(BOM) else b"") + body.encode("utf-8")
    if new == current:
        return {"ok": True, "unchanged": True, "message": "No changes to save.", "sha": base_sha}

    BACKUPS.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    backup = BACKUPS / f"{p.stem}.{stamp}{p.suffix}"
    backup.write_bytes(current)
    for old in sorted(BACKUPS.glob(f"{p.stem}.*{p.suffix}"))[:-KEEP_BACKUPS]:
        old.unlink(missing_ok=True)

    fd, tmp = tempfile.mkstemp(dir=p.parent, prefix=f".{p.name}.", suffix=".tmp")
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(new)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, p)
    except Exception:
        if os.path.exists(tmp):
            os.unlink(tmp)
        raise
    return {"ok": True, "sha": _sha(new), "message": f"Saved {rel(p)} ({check['message']})",
            "backup": rel(backup), "valid_message": check["message"]}
