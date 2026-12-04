# Local UI

A control panel for this workflow that opens in your web browser. It runs only on your own computer: nothing is uploaded anywhere, and nobody else on the network can reach it.

## Start it

Open a terminal in this folder (in VS Code: **Terminal → New Terminal**) and run:

```bash
.venv\Scripts\python -m ui        # Windows
.venv/bin/python -m ui            # macOS / Linux
```

Your browser opens at `http://127.0.0.1:8765`. Leave the terminal open while you use it; press **Ctrl+C** there to stop it. Options: `--port 8780` to use another port, `--no-browser` to not open the browser.

It needs nothing beyond the `.venv` you already use for `/review-jobs` (no Node.js, no extra packages).

### One-click shortcut

Run this once:

```bash
.venv\Scripts\python -m ui --shortcut      # Windows   (macOS: .venv/bin/python -m ui --shortcut)
```

- **Windows:** adds a **Job Workflow** icon to your Desktop and Start menu. Double-click it to open the UI. It runs quietly in the background with no terminal window. Clicking it again while the UI is running just reopens the page.
- **macOS:** adds **Job Workflow.command** to your Desktop. Double-click it.

To stop the UI, click **Stop the UI** at the bottom of the sidebar (or just leave it running: it uses almost nothing, and it stops when you sign out or restart your computer).

## What's in it

| Page | What it does |
|---|---|
| **Dashboard** | Paste job links or descriptions and press **Review postings**, or press **Run review-jobs skill** to scan your Gmail label. The run's progress appears live underneath, and new reviews show up as links when it finishes. |
| **Applications** | Every folder in `applications/`, with filters for position, company, date, fit and documents, plus keyword search (optionally inside the files). Click a row to read the fit report, resume PDF, application kit, posting and any other files without leaving the page. The **Notes** tab is a text box for your own notes on that application (contacts, dates, interview impressions, follow-ups); it saves automatically to `notes.md` in the folder. The ⤢ button next to ✕ opens the panel full screen. |
| **Interview Prep** | All `*_InterviewPrep.md` cheatsheets, with the same filters, and a button to create one for any application. `[add: …]` blanks are highlighted. |
| **Answer bank** (under Interview Prep) | Your default answers to common interview questions, in English and Spanish, side by side. Edit them, mark them approved, add your own questions, or press **Draft missing answers** to run `/answer-bank`. Saved to `profile/interview_answers.yaml` with the same checks and backups as the master profile. |
| **Practice** (under Interview Prep) | First choose the deck (your answer bank or one job's cheatsheet), language, categories and session length (10, 20 or all cards), and whether to **study the answers first** (questions and answers side by side), then press **Play**. Each card shows a question and a speaking timer (aim for 60–90 s); reveal your key points and full answer, then mark **Needs work** or **Nailed it**. Weak and new cards are picked more often. A summary at the end lets you retry the ones that need work. Ratings are kept in `ui/.practice.json`. |
| **Learning Guides** | All `*_LearningGuide.md` guides as cards listing their topics, with a reader and a button to create one. |
| **Master File** | An editor for your master profile. It checks your changes as you type, using the same rules as `jobfit validate`, and won't save a version that would break the workflow. |
| **Docs & Setup** | How the workflow fits together, your current setup status, install steps with copy buttons, every setting and command, and the full project documents. |

## How the buttons run the real workflow

The buttons don't imitate anything: they start Claude Code in this folder without a chat window (`claude -p "/review-jobs …"`), so it follows the same `.claude/skills/*/SKILL.md` instructions as typing the command yourself, and it uses your Claude plan in the same way.

- Pasted descriptions are saved to `ui/.intake/` (git-ignored) and passed to `/review-jobs` as files. Separate several descriptions with a line containing only `---`.
- Only one run at a time. **Stop** ends it; anything half-done stays in `inbox/` and the next run finishes it.
- Nobody is there to approve permission requests during these runs, so only what the skills need is pre-approved: reading and writing files in this folder, the `.venv` Python, and the `git add / commit / push` of the "Save to Git" step. Anything else is refused and listed at the end of the run. If that happens, run the skill in Claude Code instead.
- **Create interview prep / learning guide** asks you first if the file already exists, because the new one replaces it.
- The UI finds Claude Code by itself. If it says the CLI wasn't found, add `CLAUDE_CLI=<full path to claude>` to `.env` and restart it.

## Saving the master profile safely

- Your changes are checked before anything is written: the YAML must be valid and the profile must pass `jobfit validate`. Problems are shown under the editor, and the line is highlighted when the error says where it is.
- If the file changed on disk after you opened it (for example Claude edited it), the save is refused, so you never overwrite those changes without seeing them.
- The previous version is copied to `ui/.backups/` (git-ignored; the last 30 are kept) and the file's line endings and encoding are kept as they were.
- Shortcut: **Ctrl+S** (Cmd+S on Mac) saves. Leaving the page with unsaved changes asks first.

## Files

```
ui/
  __main__.py   starts the server and opens the browser
  server.py     the local web server (127.0.0.1 only)
  data.py       reads applications/, inbox/, docs and setup status
  master.py     loads, checks and saves the master profile
  runner.py     runs the skills through Claude Code and streams their progress
  static/       the web page (index.html, app.js, app.css) and vendor/ libraries
```

The libraries in `static/vendor/` are kept locally so the UI works offline: marked (Markdown), DOMPurify (sanitising), CodeMirror 5 (editor) and mammoth (Word preview), all MIT, Apache-2.0 or BSD licensed.
