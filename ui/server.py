"""HTTP server for the local UI (Python standard library only; listens on 127.0.0.1).

Safety: only requests whose Host is this machine are served (blocks DNS-rebinding), and every
state-changing request must carry the X-JobFit-UI header, which a web page on another site cannot
send without a CORS preflight that this server never approves.
"""
from __future__ import annotations

import json
import mimetypes
import threading
import time
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

from jobfit import ROOT

from . import answers, data, master, notes, runner

STATIC = ROOT / "ui" / "static"
mimetypes.add_type("text/markdown; charset=utf-8", ".md")
mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("application/vnd.openxmlformats-officedocument.wordprocessingml.document", ".docx")


class Handler(BaseHTTPRequestHandler):
    server_version = "JobFitUI/1.0"

    def log_message(self, fmt, *args):  # keep the console quiet except for errors
        if args and str(args[1] if len(args) > 1 else "").startswith(("4", "5")):
            super().log_message(fmt, *args)

    # ---------------------------------------------------------------- helpers
    def _host_ok(self) -> bool:
        host = (self.headers.get("Host") or "").rsplit(":", 1)[0].strip("[]")
        return host in {"127.0.0.1", "localhost", "::1"}

    def _json(self, obj, status=200):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _error(self, status, message):
        self._json({"error": message}, status)

    def _body(self) -> dict:
        n = int(self.headers.get("Content-Length") or 0)
        if n > 5_000_000:
            raise ValueError("Request too large.")
        return json.loads(self.rfile.read(n) or b"{}")

    def _file(self, path: Path, download=False):
        data_bytes = path.read_bytes()
        ctype = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
        if ctype.startswith("text/") and "charset" not in ctype:
            ctype += "; charset=utf-8"
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data_bytes)))
        self.send_header("Cache-Control", "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        disp = "attachment" if download else "inline"
        self.send_header("Content-Disposition", f"{disp}; filename*=UTF-8''{path.name.replace(' ', '%20')}")
        self.end_headers()
        self.wfile.write(data_bytes)

    # ---------------------------------------------------------------- GET
    def do_GET(self):
        if not self._host_ok():
            return self._error(403, "Forbidden host")
        url = urlparse(self.path)
        q = {k: v[0] for k, v in parse_qs(url.query).items()}
        p = url.path
        try:
            if p == "/api/overview":
                apps = data.applications()
                job = runner.current()
                return self._json({"applications": apps, "inbox": data.inbox_items(), "status": data.status(),
                                   "threshold": data.config().fit_threshold,
                                   "gmail_label": data.config().source_label,
                                   "job": job.summary() if job else None})
            if p == "/api/applications":
                return self._json(data.applications())
            if p == "/api/analysis":
                a = data.analysis(q.get("folder", ""))
                return self._json(a) if a is not None else self._error(404, "No analysis.json in that folder.")
            if p == "/api/search":
                return self._json(data.search(q.get("q", ""), q.get("scope", "applications")))
            if p == "/api/file":
                f = data.safe_path(unquote(q.get("path", "")))
                if not f or not f.exists():
                    return self._error(404, "File not found or not allowed.")
                return self._file(f, download=q.get("download") == "1")
            if p == "/api/master":
                return self._json(master.load())
            if p == "/api/notes":
                return self._json(notes.load(q.get("folder", "")))
            if p == "/api/answers":
                return self._json(answers.load())
            if p == "/api/practice/deck":
                return self._json(answers.job_deck(q.get("folder", "")))
            if p == "/api/practice/progress":
                return self._json(answers.progress())
            if p == "/api/docs":
                return self._json({**data.docs(), "status": data.status()})
            if p == "/api/status":
                return self._json(data.status())
            if p == "/api/job":
                job = runner.get(q["id"]) if q.get("id") else runner.current()
                return self._json(job.summary() if job else None)
            if p == "/api/job/stream":
                return self._stream(q.get("id", ""), int(q.get("from", 0)))
            return self._static(p)
        except Exception as e:  # noqa: BLE001
            return self._error(500, f"{type(e).__name__}: {e}")

    def _static(self, p: str):
        rel = "index.html" if p in ("/", "") else p.lstrip("/")
        f = (STATIC / rel).resolve()
        if not f.is_relative_to(STATIC.resolve()) or not f.is_file():
            return self._error(404, "Not found")
        return self._file(f)

    def _stream(self, job_id: str, start: int):
        job = runner.get(job_id)
        if not job:
            return self._error(404, "Unknown run.")
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        i = start
        last_ping = time.time()
        try:
            while True:
                with job.cond:
                    if i >= len(job.events) and job.status == "running":
                        job.cond.wait(timeout=15)
                    batch = job.events[i:]
                for ev in batch:
                    self.wfile.write(f"data: {json.dumps(ev, ensure_ascii=False)}\n\n".encode("utf-8"))
                    i += 1
                if batch:
                    self.wfile.flush()
                elif time.time() - last_ping > 14:
                    self.wfile.write(b": ping\n\n")
                    self.wfile.flush()
                    last_ping = time.time()
                if job.status != "running" and i >= len(job.events):
                    break
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            pass

    # ---------------------------------------------------------------- POST
    def do_POST(self):
        if not self._host_ok() or self.headers.get("X-JobFit-UI") != "1":
            return self._error(403, "Forbidden")
        p = urlparse(self.path).path
        try:
            body = self._body()
            if p == "/api/run":
                job = runner.start(body.get("action", ""), str(body.get("input", "")).strip(),
                                   bool(body.get("confirm_replace")))
                return self._json(job.summary())
            if p == "/api/stop":
                return self._json({"ok": runner.stop(body.get("id", ""))})
            if p == "/api/master/validate":
                return self._json(master.validate(str(body.get("text", ""))))
            if p == "/api/master":
                res = master.save(str(body.get("text", "")), str(body.get("sha", "")))
                return self._json(res, 200 if res.get("ok") else (409 if res.get("conflict") else 422))
            if p == "/api/shutdown":
                job = runner.current()
                if job and job.status == "running":
                    return self._error(409, "A run is still going. Stop it or wait for it first.")
                self._json({"ok": True})
                threading.Thread(target=self.server.shutdown, daemon=True).start()
                return None
            if p == "/api/answers":
                res = answers.save(body.get("questions") or [], str(body.get("sha", "")))
                return self._json(res, 200 if res.get("ok") else (409 if res.get("conflict") else 422))
            if p == "/api/notes":
                res = notes.save(str(body.get("folder", "")), str(body.get("text", "")), str(body.get("sha", "")))
                return self._json(res, 200 if res.get("ok") else (409 if res.get("conflict") else 422))
            if p == "/api/practice/rate":
                return self._json(answers.rate(str(body.get("id", "")), str(body.get("result", "")),
                                               body.get("seconds")))
            if p == "/api/practice/reset":
                return self._json({"removed": answers.reset_progress(str(body.get("prefix", "")))})
            if p == "/api/open":
                ok = data.open_in_system(str(body.get("path", "")))
                return self._json({"ok": ok}, 200 if ok else 404)
            return self._error(404, "Not found")
        except (RuntimeError, ValueError) as e:
            return self._error(HTTPStatus.CONFLICT if isinstance(e, RuntimeError) else 400, str(e))
        except Exception as e:  # noqa: BLE001
            return self._error(500, f"{type(e).__name__}: {e}")


def serve(port: int = 8765) -> None:
    httpd = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    httpd.daemon_threads = True
    httpd.serve_forever()
