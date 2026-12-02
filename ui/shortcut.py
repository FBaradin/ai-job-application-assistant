"""Create a one-click launcher for the UI (python -m ui --shortcut).

Windows: "Job Workflow" shortcuts on the Desktop and in the Start Menu. They start the UI with
pythonw (no terminal window) and open the browser; clicking again while it runs just reopens the page.
macOS: "Job Workflow.command" on the Desktop (double-click it). Linux: a .desktop launcher.
"""
from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

from jobfit import ROOT

NAME = "Job Workflow"


def _icon() -> Path | None:
    """Draw a small app icon (blue tile, white briefcase) if Pillow is available."""
    ico = ROOT / "ui" / "static" / "app.ico"
    if ico.exists():
        return ico
    try:
        from PIL import Image, ImageDraw
    except ImportError:
        return None
    s = 256
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle((0, 0, s - 1, s - 1), radius=56, fill=(47, 111, 222, 255))
    w = 18
    d.rounded_rectangle((52, 92, 204, 200), radius=14, outline="white", width=w)
    d.rounded_rectangle((96, 56, 160, 104), radius=10, outline="white", width=w)
    d.line((52, 138, 204, 138), fill="white", width=w)
    img.save(ico, sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
    return ico


def _windows(port: int) -> list[str]:
    pyw = ROOT / ".venv" / "Scripts" / "pythonw.exe"
    if not pyw.exists():
        return [f"Not found: {pyw}. Create the .venv first (see docs/GETTING_STARTED.md)."]
    icon = _icon()
    args = "-m ui" + (f" --port {port}" if port != 8765 else "")
    ps = rf"""
$ws = New-Object -ComObject WScript.Shell
$targets = @([Environment]::GetFolderPath('Desktop'), (Join-Path ([Environment]::GetFolderPath('Programs')) ''))
foreach ($dir in $targets) {{
  $lnk = $ws.CreateShortcut((Join-Path $dir '{NAME}.lnk'))
  $lnk.TargetPath = '{pyw}'
  $lnk.Arguments = '{args}'
  $lnk.WorkingDirectory = '{ROOT}'
  $lnk.Description = 'Open the job-application workflow control panel'
  {"$lnk.IconLocation = '" + str(icon) + ",0'" if icon else ""}
  $lnk.Save()
  Write-Output (Join-Path $dir '{NAME}.lnk')
}}
"""
    r = subprocess.run(["powershell", "-NoProfile", "-Command", ps], capture_output=True, text=True)
    if r.returncode != 0:
        return [f"Could not create the shortcut: {r.stderr.strip()}"]
    return [f"Created: {p}" for p in r.stdout.split("\n") if p.strip()] + [
        "Double-click it (or search 'Job Workflow' in the Start menu) to open the UI."]


def _mac_linux(port: int) -> list[str]:
    py = ROOT / ".venv" / "bin" / "python"
    desktop = Path.home() / "Desktop"
    desktop.mkdir(exist_ok=True)
    extra = f" --port {port}" if port != 8765 else ""
    if sys.platform == "darwin":
        f = desktop / f"{NAME}.command"
        f.write_text(f'#!/bin/bash\ncd "{ROOT}"\nnohup "{py}" -m ui{extra} >/dev/null 2>&1 &\nsleep 1\n'
                     f'osascript -e \'tell application "Terminal" to close front window\' >/dev/null 2>&1 &\n')
    else:
        f = desktop / f"{NAME}.desktop"
        f.write_text(f"[Desktop Entry]\nType=Application\nName={NAME}\nPath={ROOT}\n"
                     f'Exec="{py}" -m ui{extra}\nTerminal=false\n')
    os.chmod(f, 0o755)
    return [f"Created: {f}", "Double-click it to open the UI."]


def create(port: int = 8765) -> list[str]:
    return _windows(port) if sys.platform == "win32" else _mac_linux(port)
