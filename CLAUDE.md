# AI Job Application Assistant

Users of this folder may not be technical: explain things plainly, avoid jargon, and say what a command will do before asking to run it.

- **Main command:** `/review-jobs` (procedure in `.claude/skills/review-jobs/SKILL.md`).
- **Interview prep:** `/interview-prep` builds an interview cheatsheet for one folder in `applications/` (procedure in `.claude/skills/interview-prep/SKILL.md`).
- **Answer bank:** `/answer-bank` drafts default answers (English and Spanish) to common interview questions in `profile/interview_answers.yaml` (procedure in `.claude/skills/answer-bank/SKILL.md`). It never changes an existing answer; `/interview-prep` starts from these answers. Facts in it are trusted for interviews only, never for resumes or application kits. Check it with `-m jobfit answers`.
- **Learn the gaps:** `/learn-gaps` writes a short, plain-language guide that teaches the skills and concepts flagged as gaps for one folder in `applications/` (procedure in `.claude/skills/learn-gaps/SKILL.md`).
- **Local UI:** `.venv/Scripts/python -m ui` (or `.venv/bin/python -m ui`) opens a browser control panel for all of the above, the applications folder and the master profile (see `ui/README.md`). Its buttons run the same skills through the Claude Code CLI.
- **Python:** always use the virtual environment, `.venv/Scripts/python` on Windows or `.venv/bin/python` on macOS/Linux. If `.venv/` doesn't exist yet, create it first (`python -m venv .venv`, or `python3` on macOS) and install `requirements.txt` into it.
- **Commands:** `-m jobfit validate | fetch | add | list | answers | schema | build | tracker setup | tracker sync | resume`. The README's "Manual commands" section explains each one.
- **Master profile:** the file named by `profile_path` in `config.yaml` (normally `profile/master_profile.yaml`). It is the only source of truth about the user. When asked to fill it in from a resume, use only facts stated in that resume; leave the rest as `""`, then run `validate`.
- **Secrets:** never ask the user to paste passwords, app passwords or key files into the chat; they go in `.env` and `secrets/` by hand (see `docs/GETTING_STARTED.md`).
- **Setup help:** `docs/GETTING_STARTED.md` (step by step); **design:** `docs/HOW_IT_WORKS.md`.
