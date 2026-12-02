"""Interview answer bank: default answers to common interview questions (profile/interview_answers.yaml).

Written by /answer-bank (drafts) and by the user (edits, approvals); read by /interview-prep and the
local UI's practice flashcards. It is trusted for interviews only: resumes and application kits are
still built from the master profile alone.

    version: 1
    questions:
      - id: why-hire-you                 # unique, lowercase-with-dashes
        category: basic                  # one of CATEGORIES
        status: draft                    # draft | approved
        question: {en: "...", es: "..."}
        key_points: {en: ["...", "..."], es: ["...", "..."]}
        answer: {en: "...", es: "..."}   # may contain [add: ...] blanks and {company} / {role} placeholders
        notes: ""                        # private notes, never used in answers
        updated: "2026-12-02"
"""
from __future__ import annotations

import re
from pathlib import Path

import yaml

CATEGORIES = {
    "basic": "Basic questions",
    "career": "Career story",
    "behavioral": "Behavioral (STAR)",
    "ai": "Using AI at work",
    "gaps": "Gaps and tricky questions",
    "logistics": "Salary and logistics",
}
LANGS = ("en", "es")
STATUSES = ("draft", "approved")
ID_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
BLANK_RE = re.compile(r"\[(?:add|research):[^\]]*\]", re.I)


class AnswersError(ValueError):
    pass


def parse(text: str) -> dict:
    try:
        data = yaml.safe_load(text) or {}
    except yaml.YAMLError as e:
        mark = getattr(e, "problem_mark", None)
        where = f" at line {mark.line + 1}, column {mark.column + 1}" if mark else ""
        raise AnswersError(f"Answer bank is not valid YAML{where}: {getattr(e, 'problem', e)}") from e
    if not isinstance(data, dict):
        raise AnswersError("Answer bank must be a mapping with a 'questions' list.")
    return data


def problems(data: dict) -> list[str]:
    """Everything wrong with the structure, in plain words (empty list = valid)."""
    out: list[str] = []
    qs = data.get("questions")
    if qs is None:
        return ["'questions' is missing (use 'questions: []' for an empty bank)"]
    if not isinstance(qs, list):
        return ["'questions' must be a list"]
    seen: set[str] = set()
    for i, q in enumerate(qs, 1):
        where = f"question #{i}"
        if not isinstance(q, dict):
            out.append(f"{where} must be a mapping")
            continue
        qid = str(q.get("id") or "")
        where = f"question '{qid}'" if qid else where
        if not ID_RE.match(qid):
            out.append(f"{where}: id must be lowercase words joined by dashes")
        elif qid in seen:
            out.append(f"{where}: id is used twice")
        seen.add(qid)
        if q.get("category") not in CATEGORIES:
            out.append(f"{where}: category must be one of {', '.join(CATEGORIES)}")
        if q.get("status", "draft") not in STATUSES:
            out.append(f"{where}: status must be draft or approved")
        for field in ("question", "answer"):
            v = q.get(field)
            if v is None and field == "answer":
                continue                                   # a question without an answer yet is fine
            if not isinstance(v, dict):
                out.append(f"{where}: '{field}' must have en: and/or es: under it")
                continue
            for lang, text in v.items():
                if lang not in LANGS:
                    out.append(f"{where}: {field}.{lang} is not a supported language (en, es)")
                elif text is not None and not isinstance(text, str):
                    out.append(f"{where}: {field}.{lang} must be text")
            if field == "question" and not any(isinstance(v.get(lang), str) and v[lang].strip() for lang in LANGS):
                out.append(f"{where}: the question needs text under en: and/or es:")
        kp = q.get("key_points") or {}
        if not isinstance(kp, dict):
            out.append(f"{where}: key_points must have en: / es: lists")
        else:
            for lang, items in kp.items():
                if lang not in LANGS or not isinstance(items or [], list) or \
                        not all(isinstance(x, str) for x in items or []):
                    out.append(f"{where}: key_points.{lang} must be a list of short texts")
    return out


def load(path: Path) -> dict:
    if not path.exists():
        return {"version": 1, "questions": []}
    data = parse(path.read_text(encoding="utf-8"))
    bad = problems(data)
    if bad:
        raise AnswersError("Answer bank problems:\n  - " + "\n  - ".join(bad))
    return data


def summary(data: dict) -> str:
    qs = data.get("questions") or []
    approved = sum(q.get("status") == "approved" for q in qs)
    blanks = sum(len(BLANK_RE.findall(t or "")) for q in qs for t in (q.get("answer") or {}).values())
    missing = sum(1 for q in qs for lang in LANGS if not ((q.get("answer") or {}).get(lang) or "").strip())
    return (f"{len(qs)} question(s): {approved} approved, {len(qs) - approved} draft; "
            f"{blanks} blank(s) to fill; {missing} missing translation(s).")


def _empty(v) -> bool:
    return v is None or (isinstance(v, str) and not v.strip()) or (isinstance(v, list) and not any(
        str(x).strip() for x in v))


def merge(bank: dict, incoming: list[dict], today: str) -> list[str]:
    """Add drafted questions to the bank without touching anything already written.

    New ids are appended as drafts. For an existing id, only empty languages of question, answer and
    key_points are filled; status, notes and every non-empty text stay exactly as they are.
    """
    report: list[str] = []
    qs = bank.setdefault("questions", [])
    by_id = {q.get("id"): q for q in qs}
    for new in incoming:
        qid = new.get("id")
        if qid not in by_id:
            entry = {"id": qid, "category": new.get("category"), "status": "draft",
                     "question": new.get("question") or {}, "key_points": new.get("key_points") or {},
                     "answer": new.get("answer") or {}, "notes": "", "updated": today}
            qs.append(entry)
            by_id[qid] = entry
            report.append(f"added: {qid}")
            continue
        cur, filled = by_id[qid], []
        for field in ("question", "answer", "key_points"):
            target = cur.setdefault(field, {}) or {}
            cur[field] = target
            for lang, value in (new.get(field) or {}).items():
                if _empty(target.get(lang)) and not _empty(value):
                    target[lang] = value
                    filled.append(f"{field}.{lang}")
        if filled:
            cur["updated"] = today
            report.append(f"filled {', '.join(filled)}: {qid}")
    return report


# ------------------------------------------------------------------ writing (keeps it readable)
class _Dumper(yaml.SafeDumper):
    pass


def _str(dumper, value: str):
    style = "|" if "\n" in value else None
    return dumper.represent_scalar("tag:yaml.org,2002:str", value, style=style)


_Dumper.add_representer(str, _str)

HEADER = """\
# =====================================================================
#  INTERVIEW ANSWER BANK  -  your default answers to common questions
# =====================================================================
#  Drafted by /answer-bank, edited by you (the local UI's "Answer bank"
#  page is the easiest way). /interview-prep starts from these answers
#  and tailors them to each job; the "Practice" page turns them into
#  flashcards.
#
#  * Facts you write here are trusted for interviews only. Resumes and
#    application kits still use the master profile alone.
#  * [add: ...] marks a detail to fill in. {company} and {role} are
#    filled in per job by /interview-prep.
#  * status: approved = your final wording; /answer-bank never changes
#    an existing answer.
# =====================================================================

"""


def dump(data: dict) -> str:
    body = yaml.dump(data, Dumper=_Dumper, allow_unicode=True, sort_keys=False, width=100,
                     default_flow_style=False)
    return HEADER + body
