"""Start the local UI:  .venv/Scripts/python -m ui   (Windows)   |   .venv/bin/python -m ui   (macOS/Linux)

Options:
  --port 8765        port to use
  --no-browser       don't open the browser
  --shortcut         create a desktop (and Start Menu) shortcut that opens the UI with one click

If the UI is already running on that port, it just opens the browser again.
"""
from __future__ import annotations

import argparse
import sys
import threading
import urllib.request
import webbrowser

from jobfit import ROOT

LOG = ROOT / "ui" / ".ui.log"


def already_running(port: int) -> bool:
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/job", timeout=1.5) as r:
            return r.headers.get("Server", "").startswith("JobFitUI")
    except Exception:
        return False


def main() -> int:
    # Started without a console (pythonw / the shortcut): send messages to a log file instead.
    if sys.stdout is None or sys.stderr is None:
        log = open(LOG, "a", encoding="utf-8", buffering=1)
        sys.stdout = sys.stderr = log
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass
    ap = argparse.ArgumentParser(prog="ui", description="Local UI for the job-application workflow.")
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--no-browser", action="store_true", help="don't open the browser automatically")
    ap.add_argument("--shortcut", action="store_true", help="create a desktop / Start Menu shortcut")
    args = ap.parse_args()
    if args.shortcut:
        from .shortcut import create
        for line in create(args.port):
            print(line)
        return 0
    url = f"http://127.0.0.1:{args.port}/"
    if already_running(args.port):
        print(f"Already running at {url}; opening the browser.")
        if not args.no_browser:
            webbrowser.open(url)
        return 0

    from .server import serve
    if not args.no_browser:
        threading.Timer(0.8, lambda: webbrowser.open(url)).start()
    print(f"Job workflow UI running at {url}  (press Ctrl+C to stop, or use 'Stop the UI' in the sidebar)")
    try:
        serve(args.port)
    except KeyboardInterrupt:
        print("\nStopped.")
    except OSError as e:
        print(f"Could not start on port {args.port}: {e}. Try another one: python -m ui --port 8780",
              file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
