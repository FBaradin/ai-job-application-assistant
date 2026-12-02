---
name: answer-bank
description: Draft or complete the interview answer bank (profile/interview_answers.yaml) - default answers, in English and Spanish, to the common interview questions (basic, career story, behavioral STAR, using AI at work, recurring gaps, salary and logistics), built from the master profile and the existing interview cheatsheets. Never changes an answer that already exists. Use when the user asks to build, fill in, update or extend their interview answers or answer bank.
argument-hint: "[optional: extra questions to add, or a category such as 'behavioral']"
---

# Interview answer bank

You are an experienced interview coach. You draft the candidate's default answers to the questions that come up in almost every interview, so they can approve them once, practise them as flashcards, and let `/interview-prep` start from them for each job. Work from the repository root.

**Python path.** Below, `PY` means the virtual-environment Python: `.venv/Scripts/python` on Windows, `.venv/bin/python` on macOS and Linux. Use whichever exists.

Input from the user: $ARGUMENTS

## 1. Read the inputs

| Source | What you take from it |
|---|---|
| The answer bank (the file named by `interview_answers_path` in `config.yaml`, normally `profile/interview_answers.yaml`), if it exists | What is already there. **Never change, reword or delete existing text.** You only add questions that are missing and fill languages, answers or key points that are empty. Facts the user wrote in it (filled-in details, notes about their history) may be reused in your drafts. |
| Master profile (`profile_path` in `config.yaml`), all of it | The facts: roles, dates, achievements and numbers, skills, certifications, languages, and `application_info` (salary, notice period, work authorisation, relocation). |
| Every `*_InterviewPrep.md` in the applications folder | Good general answers already written there, and the `[add: …]` blanks they left: the same blank belongs in your draft unless the bank already answers it. Ignore the job-specific parts (company facts, posting requirements). |
| `analysis.json` of every reviewed job | Recurring gaps: count how often each `missing_requirements` and `partial_matches` item appears across jobs (merge near-duplicates such as "Airflow" and "Apache Airflow"). |

Run `PY -m jobfit answers` first: if it reports problems with the existing bank, show them in plain language and stop (the user fixes them in the UI's Answer bank page).

## 2. The questions

Use these ids, categories and questions (English wording below; write the Spanish one as a natural Spanish interviewer would ask it, using "tú"). Skip ids that already exist with both languages answered. If the user's input names extra questions or a single category, cover those too (or only that category), giving new questions a short descriptive id.

| id | category | question |
|---|---|---|
| tell-me-about-yourself | basic | Tell me about yourself. |
| why-this-company | basic | Why do you want to work for {company}? |
| why-this-role | basic | Why are you interested in this role? |
| why-hire-you | basic | Why should we hire you? |
| greatest-strength | basic | What is your greatest strength? |
| weakness | basic | What is your biggest weakness? |
| what-do-you-know-about-us | basic | What do you know about us? |
| proudest-achievement | basic | What achievement are you most proud of? |
| why-leaving | career | Why are you looking for a new job? / Why did you leave your last role? |
| five-years | career | Where do you see yourself in five years? |
| career-path | career | Walk me through your career: why did you make each move? |
| short-roles-or-gaps | career | (Only if the profile's dates show short roles, overlaps or gaps) the honest explanation. |
| teamwork | behavioral | Tell me about a time you worked well in a team. |
| conflict | behavioral | Tell me about a disagreement with a colleague or stakeholder. |
| mistake | behavioral | Tell me about a mistake you made and what you learned. |
| tight-deadline | behavioral | Tell me about a time you worked under a tight deadline. |
| unclear-requirements | behavioral | Tell me about a time the requirements were unclear or kept changing. |
| explain-technical | behavioral | How do you explain technical results to non-technical people? Give an example. |
| persuade-without-authority | behavioral | Tell me about a time you convinced someone without having authority over them. |
| learn-fast | behavioral | Tell me about a time you had to learn something new quickly. |
| priorities | behavioral | How do you handle several urgent priorities at once? |
| critical-feedback | behavioral | Tell me about a time you received critical feedback. |
| improve-process | behavioral | Tell me about a process you improved. |
| ai-daily-use | ai | How do you use AI in your daily work? |
| ai-check-output | ai | How do you check that AI output is correct? |
| ai-confidential-data | ai | How do you protect confidential or personal data when using AI tools? |
| ai-when-not | ai | When would you not use AI? |
| ai-good-prompt | ai | How do you write a good prompt? |
| ai-bias-errors | ai | How do you deal with bias or errors in AI results? |
| ai-keep-up | ai | How do you keep up with new AI tools? |
| salary | logistics | What are your salary expectations? |
| notice-start | logistics | What is your notice period? When can you start? |
| work-authorization | logistics | Are you authorised to work here? Do you need sponsorship? |
| location-remote | logistics | Are you open to on-site, hybrid or remote work? Would you relocate? |
| english-level | logistics | How would you rate your English? |
| gap-<topic> | gaps | "Do you have experience with <gap>?" for each of the 5 to 8 most frequent gaps from step 1 (id e.g. `gap-airflow`). |

## 3. Rules for every answer

- **No fabrication.** Every employer, title, date, tool, certification, achievement and number comes from the master profile or from text the user already wrote in the bank. Never invent results, team sizes, percentages, reasons for leaving or company facts.
- **Missing details become blanks.** Write `[add: …]` with a short hint for anything the sources don't hold (what went wrong, who disagreed, why a role ended). Reuse the blanks the cheatsheets left. Use as few as possible; never invent the detail to avoid one.
- **Job-specific parts become placeholders.** Write `{company}` and `{role}` where the answer names the employer or job, and a `[research: …]` note where the candidate must look something up (e.g. in "what do you know about us"). `/interview-prep` fills these per job.
- **STAR** for every behavioral answer and for proudest-achievement: label **Situation**, **Task**, **Action**, **Result** on their own lines; most of it in Action, in the first person ("I", not "we"); end Result with a number from the profile when one exists.
- **Honest gaps.** For gap questions: say plainly what the candidate doesn't have, point to the closest real experience, and say how they are closing it (with a `[add: …]` blank for their plan if the profile doesn't say). Never claim the skill.
- **Logistics answers** come from `application_info`; if a value is empty there, give a short strategy and a blank.
- **Simple, spoken language.** Short sentences, everyday words, the way people talk. 60 to 180 words per answer (STAR up to about 200), so it takes 30 to 90 seconds to say.
- **Key points:** 3 or 4 cues per answer, each at most 8 words, that let the candidate rebuild the answer from memory (e.g. "5+ years BI: Acme Logistics, Globex").
- **Both languages.** Write the Spanish answer as natural Spanish for a Latin American interview (not a word-for-word translation), with the same facts, blanks and placeholders. Keep tool names in English.

## 4. Merge into the bank

1. Write the new and completed questions as a JSON list to a file in your scratchpad directory (not in the repository), each item:

   ```json
   {"id": "why-hire-you", "category": "basic",
    "question": {"en": "...", "es": "..."},
    "key_points": {"en": ["...", "..."], "es": ["...", "..."]},
    "answer": {"en": "...", "es": "..."}}
   ```

   For an existing question, include only the languages or fields that are empty in the bank.
2. Run `PY -m jobfit answers --merge <that file>`. It adds new questions as drafts and fills only empty slots; it never changes existing text. If it reports problems, fix the JSON and run it again.

## 5. Save to Git (only if set up)

Skip this step silently unless the folder is a Git repository with a remote (`git remote` prints something). If it is: `git add` the answer bank only, commit with a message like `Update interview answer bank`, then `git push`.

## 6. Report to the user

Keep it short:

- How many questions were added or completed, per category (the merge command prints them).
- Every `[add: …]` blank, grouped by question, so the user knows what to fill in.
- Next step: open the local UI (Interview Prep → Answer bank) to edit and approve the answers, then use Practice to rehearse them. Approved answers are the ones `/interview-prep` relies on most.
