"""Read-only views of the repository for the UI: applications, documents, docs, setup status."""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
from datetime import datetime
from pathlib import Path

import yaml

from jobfit import ROOT
from jobfit.config import Config

FOLDER_RE = re.compile(r"^(\d{4}-\d{2}-\d{2})_(.+?)_([^_]+)$")
TEXT_EXT = {".md", ".txt", ".json", ".html", ".yaml", ".yml", ".csv"}


def config() -> Config:
    return Config.load()


def rel(p: Path) -> str:
    return p.resolve().relative_to(ROOT).as_posix()


def python_path() -> Path | None:
    for p in (ROOT / ".venv" / "Scripts" / "python.exe", ROOT / ".venv" / "bin" / "python"):
        if p.exists():
            return p
    return None


def env_values() -> dict[str, str]:
    """KEY=value pairs from .env (values never leave the server; only 'is it set' is reported)."""
    path = ROOT / ".env"
    out: dict[str, str] = {}
    if path.exists():
        for line in path.read_text(encoding="utf-8", errors="replace").splitlines():
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                out[k.strip()] = v.strip().strip('"').strip("'")
    return out


def claude_cli() -> str | None:
    """Locate the Claude Code CLI: CLAUDE_CLI in .env, then PATH, then the default install folder."""
    custom = env_values().get("CLAUDE_CLI") or os.environ.get("CLAUDE_CLI")
    if custom and Path(custom).exists():
        return custom
    found = shutil.which("claude")
    if found:
        return found
    home = Path.home()
    for p in (home / ".local" / "bin" / "claude.exe", home / ".local" / "bin" / "claude",
              home / ".claude" / "local" / "claude", Path("/opt/homebrew/bin/claude"), Path("/usr/local/bin/claude")):
        if p.exists():
            return str(p)
    return None


# ------------------------------------------------------------------ applications
def _doc_info(path: Path) -> dict:
    text = path.read_text(encoding="utf-8", errors="replace")
    headings = [m.group(2).strip() for m in re.finditer(r"^(##)\s+(.+)$", text, re.M)]
    words = len(re.findall(r"\w+", text))
    return {"file": path.name, "path": rel(path), "headings": headings, "words": words,
            "modified": datetime.fromtimestamp(path.stat().st_mtime).isoformat(timespec="minutes")}


def _kind(path: Path, prefix: str = "") -> str:
    n = path.name
    if n.endswith("_InterviewPrep.md"):
        return "interview-prep"
    if n.endswith("_LearningGuide.md"):
        return "learning-guide"
    if n.endswith("_FitReport.md"):
        return "fit-report"
    if n.endswith("_ApplicationKit.html"):
        return "application-kit"
    if n == "analysis.json":
        return "analysis"
    if n == "notes.md":
        return "notes"
    if n == "job_posting.txt":
        return "job-posting"
    # the tailored resume is <prefix>.pdf, where <prefix> is the fit report's name without _FitReport.md
    if path.suffix.lower() == ".pdf" and ((prefix and path.stem == prefix) or path.stem.endswith("_Resume")):
        return "resume"
    return "attachment"


def _split_camel(s: str) -> str:
    return re.sub(r"(?<=[a-z])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])", " ", s)


def application(folder: Path) -> dict:
    files = sorted((f for f in folder.iterdir() if f.is_file()), key=lambda f: f.name)
    report = next((f.name for f in files if f.name.endswith("_FitReport.md")), "")
    prefix = report.removesuffix("_FitReport.md")
    m = FOLDER_RE.match(folder.name)
    rec = {
        "folder": folder.name, "path": rel(folder),
        "date": m.group(1) if m else datetime.fromtimestamp(folder.stat().st_mtime).strftime("%Y-%m-%d"),
        "title": _split_camel(m.group(2)) if m else folder.name.replace("_", " "),
        "company": _split_camel(m.group(3)) if m else "",
        "location": "", "score": None, "band": "", "decision": "", "evaluable": True,
        "source": "", "role_summary": "", "gaps": 0, "reviewed": m is not None,
        "files": [{"name": f.name, "path": rel(f), "ext": f.suffix.lower(), "kind": _kind(f, prefix),
                   "size": f.stat().st_size} for f in files],
    }
    a_path = folder / "analysis.json"
    if a_path.exists():
        try:
            a = json.loads(a_path.read_text(encoding="utf-8"))
            an = a.get("analysis") or {}
            job = an.get("job") or {}
            match = an.get("match") or {}
            rec.update({
                "title": job.get("title") or rec["title"], "company": job.get("company") or rec["company"],
                "location": job.get("location", ""), "score": a.get("score"), "band": a.get("band", ""),
                "decision": (an.get("recommendation") or {}).get("decision", ""),
                "evaluable": job.get("is_evaluable", True), "role_summary": an.get("role_summary", ""),
                "source": (a.get("meta") or {}).get("source", ""),
                "gaps": len(match.get("missing_requirements") or []) + len(match.get("partial_matches") or []),
                "reviewed": True,
            })
        except (ValueError, OSError):
            pass
    kinds = {f["kind"] for f in rec["files"]}
    rec["has_resume"] = "resume" in kinds
    rec["has_kit"] = "application-kit" in kinds
    rec["prep"] = next((_doc_info(f) for f in files if _kind(f) == "interview-prep"), None)
    rec["guide"] = next((_doc_info(f) for f in files if _kind(f) == "learning-guide"), None)
    return rec


def applications() -> list[dict]:
    out_dir = config().output_dir
    if not out_dir.exists():
        return []
    apps = [application(f) for f in out_dir.iterdir() if f.is_dir() and not f.name.startswith(".")]
    return sorted(apps, key=lambda a: (a["date"], a["folder"]), reverse=True)


def analysis(folder: str) -> dict | None:
    p = safe_path(f"{rel(config().output_dir)}/{folder}/analysis.json")
    if p is None or not p.exists():
        return None
    return json.loads(p.read_text(encoding="utf-8"))


def search(query: str, scope: str) -> list[str]:
    """Folder names whose files contain every word of the query (case-insensitive)."""
    terms = [t for t in query.lower().split() if t]
    if not terms:
        return []
    want = {"applications": None, "prep": "_InterviewPrep.md", "guides": "_LearningGuide.md"}.get(scope)
    hits = []
    out_dir = config().output_dir
    for folder in out_dir.iterdir() if out_dir.exists() else []:
        if not folder.is_dir():
            continue
        blob = folder.name.lower()
        for f in folder.iterdir():
            if f.is_file() and f.suffix.lower() in TEXT_EXT and (want is None or f.name.endswith(want)):
                try:
                    blob += "\n" + f.read_text(encoding="utf-8", errors="ignore").lower()
                except OSError:
                    pass
        if all(t in blob for t in terms):
            hits.append(folder.name)
    return hits


def inbox_items() -> list[dict]:
    inbox = ROOT / "inbox"
    items = []
    for p in sorted(inbox.iterdir()) if inbox.exists() else []:
        if not (p / "posting.txt").exists():
            continue
        meta = {}
        try:
            meta = json.loads((p / "meta.json").read_text(encoding="utf-8"))
        except (ValueError, OSError):
            pass
        items.append({"id": p.name, "source": meta.get("source", ""), "subject": meta.get("subject", ""),
                      "created": meta.get("created", ""), "analysis": (p / "analysis.json").exists(),
                      "tailoring": (p / "tailoring.json").exists()})
    return items


# ------------------------------------------------------------------ safe file access
def safe_path(relpath: str) -> Path | None:
    """Resolve a path the UI may read: inside the applications folder or one of the documentation files."""
    try:
        p = (ROOT / relpath).resolve()
    except (OSError, ValueError):
        return None
    allowed_dirs = [config().output_dir.resolve(), (ROOT / "docs").resolve(), (ROOT / ".claude" / "skills").resolve(),
                    (ROOT / "prompts").resolve(), (ROOT / "samples").resolve()]
    allowed_files = {(ROOT / n).resolve() for n in ("README.md", "CLAUDE.md", "config.yaml", ".env.example",
                                                    "requirements.txt", "ui/README.md")}
    if p in allowed_files or any(p.is_relative_to(d) for d in allowed_dirs):
        return p if p.is_file() or not p.exists() else None
    return None


def open_in_system(relpath: str) -> bool:
    p = safe_path(relpath)
    if p is None:
        p = (ROOT / relpath).resolve()
        if not (p.is_dir() and p.is_relative_to(config().output_dir.resolve())):
            return False
    if sys.platform == "win32":
        os.startfile(p)  # noqa: S606 - local desktop action requested by the user
    elif sys.platform == "darwin":
        subprocess.Popen(["open", str(p)])
    else:
        subprocess.Popen(["xdg-open", str(p)])
    return True


# ------------------------------------------------------------------ setup status
def status() -> list[dict]:
    cfg = config()
    env = env_values()
    checks = []

    def add(key, label, ok, detail, level="error"):
        checks.append({"key": key, "label": label, "ok": bool(ok), "detail": detail, "level": "ok" if ok else level})

    py = python_path()
    add("venv", "Python environment (.venv)", py, rel(py) if py else
        "Missing. Create it: python -m venv .venv, then install requirements.txt into it.")
    cli = claude_cli()
    add("claude", "Claude Code CLI", cli, cli or "Not found. Install Claude Code, or set CLAUDE_CLI=<path> in .env.")
    from jobfit.profile import Profile, ProfileError
    try:
        prof = Profile.load(cfg.profile_path)
        add("profile", "Master profile", True, f"{rel(cfg.profile_path)}: {len(prof.experience)} role(s), "
            f"{len(prof.all_skills)} skills")
    except ProfileError as e:
        add("profile", "Master profile", False, str(e))
    gmail = bool(env.get("GMAIL_ADDRESS")) and bool(env.get("GMAIL_APP_PASSWORD")) \
        and env.get("GMAIL_APP_PASSWORD") != "abcd efgh ijkl mnop"
    add("gmail", "Gmail connection (.env)", gmail, "GMAIL_ADDRESS and GMAIL_APP_PASSWORD are set" if gmail else
        "Not set up: inbox scanning needs GMAIL_ADDRESS and GMAIL_APP_PASSWORD in .env "
        "(docs/GETTING_STARTED.md, part 5).", "warn")
    if cfg.tracker_enabled:
        key = env.get("GOOGLE_SERVICE_ACCOUNT_FILE", "")
        tr = bool(env.get("GOOGLE_SHEET_ID")) and bool(key) and (ROOT / key).exists()
        add("tracker", "Google Sheets tracker", tr, "Key file and sheet id are set" if tr else
            "Enabled in config.yaml but GOOGLE_SHEET_ID or the key file is missing (docs/GETTING_STARTED.md, part 6).",
            "warn")
    else:
        add("tracker", "Google Sheets tracker", True, "Disabled in config.yaml (tracker.enabled: false)")
    git_remote = (ROOT / ".git").exists() and subprocess.run(
        ["git", "remote"], cwd=ROOT, capture_output=True, text=True,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0)).stdout.strip()
    add("git", "Git remote (auto-commit of reviews)", git_remote, "Reviews are committed and pushed after each run"
        if git_remote else "No remote: results stay local only (that's fine).", "warn")
    return checks


# ------------------------------------------------------------------ documentation sources
def _frontmatter(text: str) -> tuple[dict, str]:
    m = re.match(r"^---\s*\n(.*?)\n---\s*\n", text, re.S)
    if not m:
        return {}, text
    try:
        return yaml.safe_load(m.group(1)) or {}, text[m.end():]
    except yaml.YAMLError:
        return {}, text[m.end():]


def _cli_commands() -> list[dict]:
    """Parse the usage block at the top of jobfit/__main__.py (the CLI's own help text)."""
    doc = (ROOT / "jobfit" / "__main__.py").read_text(encoding="utf-8").split('"""')[1]
    rows: list[dict] = []
    for line in doc.splitlines():
        m = re.match(r"^\s{2}python -m jobfit (\S.*?)\s{2,}(.+)$", line)
        if m:
            rows.append({"command": f"python -m jobfit {m.group(1).strip()}", "description": m.group(2).strip()})
        elif rows and line.strip() and line.startswith(" " * 20):
            rows[-1]["description"] += " " + line.strip().strip("()")
    return rows


def _config_rows() -> list[dict]:
    rows, section = [], ""
    for line in (ROOT / "config.yaml").read_text(encoding="utf-8").splitlines():
        m = re.match(r"^(\s*)([A-Za-z_]+):\s*(.*?)\s*(?:#\s*(.*))?$", line)
        if not m or line.lstrip().startswith("#"):
            continue
        indent, key, value, comment = m.groups()
        if not indent:
            section = key if not value else ""
            if not value:
                continue
        rows.append({"key": f"{section}.{key}" if indent and section else key, "value": value,
                     "comment": comment or ""})
    # attach the comment lines that sit above a nested key
    lines = (ROOT / "config.yaml").read_text(encoding="utf-8").splitlines()
    pending: list[str] = []
    notes: dict[str, str] = {}
    section = ""
    for line in lines:
        s = line.strip()
        if s.startswith("#"):
            pending.append(s.lstrip("# ").strip())
            continue
        m = re.match(r"^(\s*)([A-Za-z_]+):", line)
        if m:
            if not m.group(1):
                section = m.group(2)
            key = f"{section}.{m.group(2)}" if m.group(1) else m.group(2)
            if pending and m.group(1):
                notes[key] = " ".join(pending)
        pending = []
    for r in rows:
        if not r["comment"] and r["key"] in notes:
            r["comment"] = notes[r["key"]]
    return rows


def docs() -> dict:
    sources = []

    def add(doc_id, title, path, group):
        p = ROOT / path
        if p.exists():
            sources.append({"id": doc_id, "title": title, "path": path, "group": group,
                            "markdown": p.read_text(encoding="utf-8", errors="replace")})

    add("readme", "README", "README.md", "Guides")
    add("getting-started", "Getting started", "docs/GETTING_STARTED.md", "Guides")
    add("how-it-works", "How it works", "docs/HOW_IT_WORKS.md", "Guides")
    add("claude-md", "CLAUDE.md (assistant instructions)", "CLAUDE.md", "Guides")
    add("ui-readme", "Local UI", "ui/README.md", "Guides")
    skills = []
    for skill_md in sorted((ROOT / ".claude" / "skills").glob("*/SKILL.md")):
        fm, body = _frontmatter(skill_md.read_text(encoding="utf-8"))
        name = fm.get("name", skill_md.parent.name)
        skills.append({"name": name, "description": fm.get("description", ""),
                       "argument_hint": fm.get("argument-hint", ""), "path": rel(skill_md),
                       "steps": re.findall(r"^## (.+)$", body, re.M)})
        sources.append({"id": f"skill-{name}", "title": f"/{name} (SKILL.md)", "path": rel(skill_md),
                        "group": "Skills", "markdown": body})
    for p in sorted((ROOT / "prompts").glob("*.md")):
        add(f"prompt-{p.stem}", f"prompts/{p.name}", rel(p), "Prompts")
    env_keys = []
    env = env_values()
    if (ROOT / ".env.example").exists():
        comment: list[str] = []
        for line in (ROOT / ".env.example").read_text(encoding="utf-8").splitlines():
            s = line.strip()
            if s.startswith("#"):
                comment.append(s.lstrip("# "))
            elif "=" in s:
                k = s.split("=", 1)[0].strip()
                env_keys.append({"key": k, "note": " ".join(comment), "set": bool(env.get(k))})
                comment = []
            else:
                comment = []
    how = ROOT / "docs" / "HOW_IT_WORKS.md"
    how_titles = dict(re.findall(r"^#### `([\w.]+\.py)`: (.+)$", how.read_text(encoding="utf-8"), re.M)) \
        if how.exists() else {}
    modules = []
    for p in sorted((ROOT / "jobfit").glob("*.py")):
        text = p.read_text(encoding="utf-8")
        m = re.match(r'\s*(?:#.*\n)*\s*"""(.*?)(?:\n|""")', text)
        modules.append({"path": rel(p), "title": how_titles.get(p.name, ""),
                        "summary": m.group(1).strip() if m else ""})
    cfg = config()
    return {
        "sources": sources, "skills": skills, "cli": _cli_commands(), "config": _config_rows(),
        "config_text": (ROOT / "config.yaml").read_text(encoding="utf-8"), "env": env_keys,
        "modules": modules, "requirements": (ROOT / "requirements.txt").read_text(encoding="utf-8").split(),
        "paths": {"profile": rel(cfg.profile_path), "applications": rel(cfg.output_dir), "inbox": "inbox",
                  "python": "python -m ui"},
        "threshold": cfg.fit_threshold, "platform": sys.platform,
    }
