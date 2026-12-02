"""Run the workflow's skills through the Claude Code CLI (headless) and stream progress to the browser.

Each run is the real skill: `claude -p "/review-jobs ..." --output-format stream-json`, started in the
repository root, so it reads .claude/skills/<name>/SKILL.md and does exactly what typing the command in
Claude Code does. Only the tools the skills need are pre-approved (file tools, the .venv Python and the
git commands of the "Save to Git" step); anything else is refused automatically, since nobody is there
to answer a permission prompt.
"""
from __future__ import annotations

import json
import re
import subprocess
import sys
import threading
import time
import uuid
from datetime import datetime
from pathlib import Path

from jobfit import ROOT

from . import data

INTAKE = ROOT / "ui" / ".intake"
URL_RE = re.compile(r"^https?://\S+$")
SEPARATOR_RE = re.compile(r"^\s*(-{3,}|={3,})\s*$")

# Commands the skills run. On Windows Claude may use either its Bash or its PowerShell tool, so each
# command is approved for both.
_COMMANDS = [
    ".venv/Scripts/python", ".venv/Scripts/python.exe", ".venv\\Scripts\\python", ".venv\\Scripts\\python.exe",
    ".venv/bin/python", "python -m venv", "python3 -m venv",
    "git remote", "git status", "git add", "git commit", "git push", "git log", "git diff",
    "ls", "Get-ChildItem",
]
ALLOWED_TOOLS = ["Read", "Write", "Edit", "Glob", "Grep", "Skill", "TodoWrite"] + [
    f"{shell}({cmd}:*)" for shell in ("Bash", "PowerShell") for cmd in _COMMANDS]
RUN_NOTE = ("You are running unattended from the local UI: nobody can answer permission prompts. Use the Bash "
            "tool (not PowerShell) for shell commands, run each command as its own tool call (no chaining with "
            "&&, ; or |), and call git and .venv/Scripts/python (or .venv/bin/python) directly, so the "
            "pre-approved commands match.")

SKILLS = {"review-jobs", "interview-prep", "learn-gaps", "answer-bank"}


class Job:
    def __init__(self, kind: str, title: str, prompt: str):
        self.id = uuid.uuid4().hex[:12]
        self.kind, self.title, self.prompt = kind, title, prompt
        self.started = datetime.now().isoformat(timespec="seconds")
        self.ended: str | None = None
        self.status = "running"
        self.events: list[dict] = []
        self.cond = threading.Condition()
        self.proc: subprocess.Popen | None = None
        self.stop_requested = False
        self.before = {a["folder"] for a in data.applications()}
        self.prep_before = {a["folder"] for a in data.applications() if a["prep"]}
        self.guide_before = {a["folder"] for a in data.applications() if a["guide"]}
        bank = data.config().answers_path
        self.bank_before = bank.stat().st_mtime if bank.exists() else 0

    def emit(self, t: str, **kw) -> None:
        with self.cond:
            self.events.append({"seq": len(self.events), "t": t, "ts": time.time(), **kw})
            self.cond.notify_all()

    def summary(self) -> dict:
        return {"id": self.id, "kind": self.kind, "title": self.title, "status": self.status,
                "started": self.started, "ended": self.ended, "events": len(self.events)}


_lock = threading.Lock()
_current: Job | None = None
_history: dict[str, Job] = {}


def current() -> Job | None:
    return _current


def get(job_id: str) -> Job | None:
    return _history.get(job_id)


# ------------------------------------------------------------------ intake parsing
def split_intake(raw: str) -> tuple[list[str], list[str]]:
    """Turn pasted text into skill inputs: URLs as-is, each pasted description saved to a file.

    Blocks are separated by a line of --- (or ===). A block whose lines are all URLs gives one input
    per URL; any other block is one job description.
    """
    blocks, cur = [], []
    for line in raw.replace("\r\n", "\n").split("\n"):
        if SEPARATOR_RE.match(line):
            blocks.append(cur)
            cur = []
        else:
            cur.append(line)
    blocks.append(cur)
    inputs, notes = [], []
    INTAKE.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    n = 0
    for block in blocks:
        lines = [ln.strip() for ln in block if ln.strip()]
        if not lines:
            continue
        if all(URL_RE.match(ln) for ln in lines):
            inputs.extend(lines)
            continue
        text = "\n".join(block).strip()
        n += 1
        f = INTAKE / f"pasted-{stamp}-{n}.txt"
        f.write_text(text + "\n", encoding="utf-8")
        inputs.append(data.rel(f))
        if len(text) < 300:
            notes.append(f"Pasted text #{n} is short ({len(text)} characters); the review may mark it "
                         f"not evaluable.")
    return inputs, notes


# ------------------------------------------------------------------ starting a run
def start(kind: str, arg: str = "", confirm_replace: bool = False) -> Job:
    global _current
    with _lock:
        if _current and _current.status == "running":
            raise RuntimeError(f"Another run is still going: {_current.title}. Wait for it or stop it first.")
        cli = data.claude_cli()
        if not cli:
            raise RuntimeError("Claude Code CLI not found. Install Claude Code, or add CLAUDE_CLI=<full path to "
                               "claude> to .env, then restart the UI.")
        notes: list[str] = []
        if kind == "intake":
            inputs, notes = split_intake(arg)
            if not inputs:
                raise ValueError("Paste at least one job URL or job description.")
            skill = "review-jobs"
            listing = "\n".join(inputs)
            prompt = (f"/review-jobs {listing}" if len(inputs) == 1 else
                      f"/review-jobs Review each of these {len(inputs)} job postings (one per line; each is a "
                      f"file path or a URL, queue every one with `add` before reviewing):\n{listing}")
            title = f"Review {len(inputs)} pasted posting{'s' if len(inputs) > 1 else ''}"
        elif kind in SKILLS:
            skill = kind
            if kind in ("interview-prep", "learn-gaps") and not arg:
                raise ValueError("Choose an application folder first.")
            prompt = f"/{kind} {arg}".strip()
            if confirm_replace:
                prompt += ("\n\n(Started from the local UI: the user already confirmed that an existing file for "
                           "this folder may be replaced.)")
            title = {"review-jobs": "Scan inbox (/review-jobs)", "interview-prep": f"Interview prep: {arg}",
                     "learn-gaps": f"Learning guide: {arg}",
                     "answer-bank": "Draft answer bank (/answer-bank)" + (f": {arg}" if arg else "")}[kind]
        else:
            raise ValueError(f"Unknown action: {kind}")
        job = Job(kind, title, prompt)
        _current = job
        _history[job.id] = job
        cmd = [cli, "-p", prompt, "--output-format", "stream-json", "--verbose", "--append-system-prompt", RUN_NOTE, "--allowedTools", *ALLOWED_TOOLS]
        job.emit("start", title=title, skill=skill, command=f"claude -p \"{prompt.splitlines()[0][:160]}\" "
                 f"--output-format stream-json", notes=notes)
        threading.Thread(target=_run, args=(job, cmd), daemon=True).start()
        return job


def stop(job_id: str) -> bool:
    job = _history.get(job_id)
    if not job or job.status != "running" or not job.proc:
        return False
    job.stop_requested = True
    if sys.platform == "win32":
        subprocess.run(["taskkill", "/PID", str(job.proc.pid), "/T", "/F"], capture_output=True,
                       creationflags=subprocess.CREATE_NO_WINDOW)
    else:
        job.proc.terminate()
    return True


# ------------------------------------------------------------------ streaming
def _short(value, limit=4000) -> str:
    s = value if isinstance(value, str) else json.dumps(value, ensure_ascii=False)
    return s if len(s) <= limit else s[:limit] + f"\n… ({len(s) - limit} more characters)"


def _tool_label(name: str, inp: dict) -> str:
    if name in ("Bash", "PowerShell"):
        return inp.get("command", "")
    if name in ("Read", "Write", "Edit", "NotebookEdit"):
        return data_rel(inp.get("file_path", ""))
    if name in ("Glob", "Grep"):
        return inp.get("pattern", "") + (f"  in {inp['path']}" if inp.get("path") else "")
    if name == "Skill":
        return f"/{inp.get('skill', '')} {inp.get('args', '')}".strip()
    if name == "TodoWrite":
        return f"{len(inp.get('todos', []))} step(s)"
    return _short(inp, 300)


def data_rel(path: str) -> str:
    try:
        return Path(path).resolve().relative_to(ROOT).as_posix()
    except ValueError:
        return path


def _handle(job: Job, ev: dict) -> None:
    t = ev.get("type")
    if t == "system" and ev.get("subtype") == "init":
        job.emit("info", text=f"Claude session started (model {ev.get('model', '?')}).")
    elif t == "assistant":
        for block in (ev.get("message") or {}).get("content") or []:
            if block.get("type") == "text" and block.get("text", "").strip():
                job.emit("text", text=block["text"])
            elif block.get("type") == "tool_use":
                inp = block.get("input") or {}
                job.emit("tool", id=block.get("id"), name=block.get("name"),
                         label=_tool_label(block.get("name", ""), inp),
                         todos=inp.get("todos") if block.get("name") == "TodoWrite" else None)
    elif t == "user":
        for block in (ev.get("message") or {}).get("content") or []:
            if isinstance(block, dict) and block.get("type") == "tool_result":
                content = block.get("content")
                if isinstance(content, list):
                    content = "\n".join(c.get("text", "") for c in content if isinstance(c, dict))
                job.emit("tool_result", id=block.get("tool_use_id"), text=_short(content or ""),
                         is_error=bool(block.get("is_error")))
    elif t == "result":
        job.emit("result", text=ev.get("result", ""), is_error=bool(ev.get("is_error")),
                 cost=ev.get("total_cost_usd"), duration_ms=ev.get("duration_ms"), turns=ev.get("num_turns"),
                 denied=[d.get("tool_name") for d in ev.get("permission_denials") or []])


def _run(job: Job, cmd: list[str]) -> None:
    # no console window pops up when the UI itself runs without one (desktop shortcut)
    flags = subprocess.CREATE_NEW_PROCESS_GROUP | subprocess.CREATE_NO_WINDOW if sys.platform == "win32" else 0
    try:
        job.proc = subprocess.Popen(cmd, cwd=ROOT, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                                    stderr=subprocess.PIPE, creationflags=flags)
    except OSError as e:
        job.emit("error", text=f"Could not start Claude Code: {e}")
        _finish(job, "failed", None)
        return

    def read_err():
        for line in job.proc.stderr:
            s = line.decode("utf-8", errors="replace").rstrip()
            if s:
                job.emit("stderr", text=s)
    threading.Thread(target=read_err, daemon=True).start()

    for line in job.proc.stdout:
        s = line.decode("utf-8", errors="replace").strip()
        if not s:
            continue
        try:
            _handle(job, json.loads(s))
        except ValueError:
            job.emit("stderr", text=s)
    code = job.proc.wait()
    if job.stop_requested:
        _finish(job, "stopped", code)
    else:
        failed = code != 0 or any(e["t"] == "result" and e.get("is_error") for e in job.events)
        _finish(job, "failed" if failed else "done", code)


def _finish(job: Job, status: str, code) -> None:
    apps = data.applications()
    new = [a for a in apps if a["folder"] not in job.before]
    new_prep = [a["folder"] for a in apps if a["prep"] and a["folder"] not in job.prep_before]
    new_guides = [a["folder"] for a in apps if a["guide"] and a["folder"] not in job.guide_before]
    bank = data.config().answers_path
    bank_changed = bank.exists() and bank.stat().st_mtime != job.bank_before
    job.emit("outputs", bank=bank_changed, apps=[{k: a[k] for k in ("folder", "title", "company", "score", "band", "decision",
                                                  "has_resume", "date")} for a in new],
             prep=new_prep, guides=new_guides, inbox=data.inbox_items())
    job.status = status
    job.ended = datetime.now().isoformat(timespec="seconds")
    job.emit("end", status=status, code=code)
