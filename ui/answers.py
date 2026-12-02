"""Answer bank and practice decks for the UI.

- The bank (profile/interview_answers.yaml) is read and saved here with the same safety as the master
  profile: structure check, refusal of stale saves, backup to ui/.backups/, atomic write.
- Practice decks come from the bank or from one job's *_InterviewPrep.md cheatsheet.
- Self-ratings are kept in ui/.practice.json (git-ignored), so weak cards come back more often.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import tempfile
import threading
from datetime import datetime
from pathlib import Path

from jobfit import ROOT
from jobfit.answers import BLANK_RE, CATEGORIES, AnswersError, dump, parse, problems, summary

from .data import config, rel, safe_path

BACKUPS = ROOT / "ui" / ".backups"
PROGRESS = ROOT / "ui" / ".practice.json"
_progress_lock = threading.Lock()


def _sha(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


# ------------------------------------------------------------------ bank
def load() -> dict:
    p = config().answers_path
    base = {"path": rel(p) if p.is_relative_to(ROOT) else str(p), "categories": CATEGORIES}
    if not p.exists():
        return {**base, "exists": False, "sha": "", "questions": [], "valid": True,
                "message": "No answer bank yet. Create the first draft with /answer-bank (button above)."}
    raw = p.read_bytes()
    try:
        data = parse(raw.decode("utf-8"))
        bad = problems(data)
    except AnswersError as e:
        return {**base, "exists": True, "sha": _sha(raw), "questions": [], "valid": False, "message": str(e)}
    if bad:
        return {**base, "exists": True, "sha": _sha(raw), "questions": [], "valid": False,
                "message": "Answer bank problems (fix the file, or run python -m jobfit answers):\n  - " + "\n  - ".join(bad)}
    return {**base, "exists": True, "sha": _sha(raw), "questions": data.get("questions") or [], "valid": True,
            "message": summary(data), "version": data.get("version", 1)}


def save(questions: list, base_sha: str) -> dict:
    p = config().answers_path
    current = p.read_bytes() if p.exists() else b""
    if (_sha(current) if current else "") != base_sha:
        return {"ok": False, "conflict": True,
                "message": "The answer bank changed on disk since you opened it (for example /answer-bank added "
                           "answers). Reload to see it; your unsaved edit is still on screen."}
    data = {"version": 1, "questions": questions}
    bad = problems(data)
    if bad:
        return {"ok": False, "message": "Not saved:\n  - " + "\n  - ".join(bad)}
    text = dump(data)
    if current:
        BACKUPS.mkdir(parents=True, exist_ok=True)
        stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
        (BACKUPS / f"{p.stem}.{stamp}{p.suffix}").write_bytes(current)
        for old in sorted(BACKUPS.glob(f"{p.stem}.*{p.suffix}"))[:-30]:
            old.unlink(missing_ok=True)
    eol = "\r\n" if b"\r\n" in current else "\n"
    new = text.replace("\n", eol).encode("utf-8")
    p.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=p.parent, prefix=f".{p.name}.", suffix=".tmp")
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(new)
        os.replace(tmp, p)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)
    return {"ok": True, "sha": _sha(new), "message": f"Saved. {summary(data)}"}


# ------------------------------------------------------------------ job decks (from a cheatsheet)
SKIP_SECTION = re.compile(r"quick view|vista r[aá]pida|success stor|historias|story bank|questions to ask|"
                          r"preguntas para|closing|cierre|day-before|d[ií]a antes|checklist", re.I)
TELL_ME = re.compile(r"tell me about yourself|h[aá]blame de ti|cu[eé]ntame (sobre|de) ti", re.I)
BOLD_LINE = re.compile(r"^\*\*(.+?)\*\*\s*(\*\((.+?)\)\*)?\s*$")


def _clean_q(text: str) -> str:
    text = re.sub(r"^\d+\.\s*", "", text.strip())
    return text.strip().strip('"“”').strip()


def job_deck(folder: str) -> dict:
    out_dir = rel(config().output_dir)
    d = safe_path(f"{out_dir}/{folder}/x")
    folder_path = d.parent if d else None
    prep = next(folder_path.glob("*_InterviewPrep.md"), None) if folder_path and folder_path.is_dir() else None
    if not prep:
        raise ValueError("That application has no interview cheatsheet yet.")
    cards, section, cur = [], "", None

    def close():
        if cur and cur["answer"].strip():
            cur["answer"] = cur["answer"].strip()
            cards.append(cur)

    for line in prep.read_text(encoding="utf-8").splitlines():
        h = re.match(r"^(#{2,3})\s+(.+)$", line)
        if h:
            close()
            cur = None
            if h.group(1) == "##":
                section = re.sub(r"\s*\(\d+\)$", "", re.sub(r"^\d+\.\s*", "", h.group(2))).strip()
                if TELL_ME.search(section) and not SKIP_SECTION.search(section):
                    cur = {"question": section.rstrip(".") + ".", "answer": "", "section": section, "tag": ""}
            continue
        if SKIP_SECTION.search(section):
            continue
        b = BOLD_LINE.match(line.strip())
        if b and not re.match(r"^(Situation|Task|Action|Result|Situaci[oó]n|Tarea|Acci[oó]n|Resultado)\b", b.group(1)):
            q = _clean_q(b.group(1))
            if cur and TELL_ME.search(cur["section"]) and not cur["answer"].strip() and TELL_ME.search(q):
                continue                                    # "Tell me about yourself." repeated under its heading
            close()
            cur = {"question": q, "answer": "", "section": section, "tag": (b.group(3) or "").strip()}
            continue
        if cur is not None:
            cur["answer"] += line + "\n"
    close()
    for c in cards:
        c["id"] = f"job:{folder}:{hashlib.sha1(c['question'].encode('utf-8')).hexdigest()[:10]}"
        c["blanks"] = len(BLANK_RE.findall(c["answer"]))
    return {"folder": folder, "file": rel(prep), "cards": cards,
            "sections": list(dict.fromkeys(c["section"] for c in cards))}


# ------------------------------------------------------------------ practice progress
def progress() -> dict:
    with _progress_lock:
        try:
            return json.loads(PROGRESS.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return {}


def rate(card_id: str, result: str, seconds: float | None) -> dict:
    if result not in ("nailed", "needs_work"):
        raise ValueError("result must be nailed or needs_work")
    with _progress_lock:
        try:
            data = json.loads(PROGRESS.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            data = {}
        rec = data.setdefault(card_id, {"nailed": 0, "needs_work": 0})
        rec[result] += 1
        rec["last"] = result
        rec["at"] = datetime.now().isoformat(timespec="seconds")
        if seconds:
            rec["seconds"] = round(float(seconds))
        PROGRESS.write_text(json.dumps(data, indent=1, ensure_ascii=False), encoding="utf-8")
        return rec


def reset_progress(prefix: str) -> int:
    with _progress_lock:
        try:
            data = json.loads(PROGRESS.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            data = {}
        keep = {k: v for k, v in data.items() if not k.startswith(prefix)}
        PROGRESS.write_text(json.dumps(keep, indent=1, ensure_ascii=False), encoding="utf-8")
        return len(data) - len(keep)
