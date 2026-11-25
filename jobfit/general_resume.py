"""General (untailored) resume built straight from the master profile.

For a personal website, LinkedIn or anywhere a single all-purpose resume is needed. It uses the
same builder and PDF renderer as tailored resumes, so the layout matches. Nothing is invented:
every line comes from the master profile. Optional settings choose what to include.

Settings file (optional, private): profile/general_resume.yaml

    output: applications/General_Resume/JaneDoe_Resume.pdf   # default: applications/General_Resume/<Name>_Resume.pdf
    page_size: A4                 # letter | A4; default: resume.page_size in config.yaml
    max_pages: 2                  # warn when the PDF is longer
    include_phone: false          # default false: a general resume is often shared publicly
    include_languages: true
    summary: ""                   # "" = the profile's professional_profile
    section_order: [summary, experience, projects, education, certifications, skills]
    skill_labels:                 # display names for the keys under skills:
      bi_visualization: BI & Visualization
    skip_skill_groups: []         # skill group keys to leave out
    experience_bullets:           # which bullets to keep (1-based), by experience id; others keep all
      some-role-id: [1, 2]
    project_bullets:              # same, by project id
      some-project-id: [2]
"""
from __future__ import annotations

import re
from pathlib import Path

import yaml

from . import ROOT
from .naming import _part
from .profile import Profile, ProfileError
from .render_pdf import render_resume_pdf
from .resume import SECTION_TITLES, build_resume, resume_markdown

SETTINGS_PATH = ROOT / "profile" / "general_resume.yaml"
DEFAULT_ORDER = ["summary", "experience", "projects", "education", "certifications", "skills"]


def load_settings(path: Path = SETTINGS_PATH) -> dict:
    if not path.exists():
        return {}
    data = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    if not isinstance(data, dict):
        raise ProfileError(f"{path.name}: expected key: value settings at the top level.")
    return data


def _keep(items: list[str], picks, what: str) -> list[str]:
    """Bullets selected by 1-based position; all of them when no selection is given."""
    if picks is None:
        return list(items)
    bad = [n for n in picks if not isinstance(n, int) or not 1 <= n <= len(items)]
    if bad:
        raise ProfileError(f"general_resume: {what} has {len(items)} bullet(s); invalid position(s) {bad}.")
    return [items[n - 1] for n in picks]


def _check_ids(selection: dict, valid: dict, key: str) -> None:
    unknown = sorted(set(selection) - set(valid))
    if unknown:
        raise ProfileError(f"general_resume: unknown id(s) under {key}: {unknown}. "
                           f"Valid ids: {sorted(valid)}")


def build_general_resume(profile: Profile, settings: dict, max_bullets: int) -> dict:
    exp_sel = settings.get("experience_bullets") or {}
    proj_sel = settings.get("project_bullets") or {}
    _check_ids(exp_sel, profile.by_id("experience"), "experience_bullets")
    _check_ids(proj_sel, profile.by_id("projects"), "project_bullets")

    order = [s for s in settings.get("section_order") or DEFAULT_ORDER if s in SECTION_TITLES]
    labels = settings.get("skill_labels") or {}
    skip = set(settings.get("skip_skill_groups") or [])
    summary = str(settings.get("summary") or "").strip() or \
        " ".join(str(profile.data.get("professional_profile") or "").split())

    draft = {
        "summary": summary,
        "experience": [{"experience_id": e["id"],
                        "bullets": _keep(e.get("bullets") or [], exp_sel.get(e["id"]), f"experience '{e['id']}'")}
                       for e in profile.experience],
        "education_ids": [e["id"] for e in profile.education],
        "certification_ids": [c["id"] for c in profile.certifications],
        "projects": [{"project_id": p["id"],
                      "bullets": _keep(p.get("bullets") or [], proj_sel.get(p["id"]), f"project '{p['id']}'")}
                     for p in profile.projects],
        "skill_groups": [{"label": labels.get(k) or k.replace("_", " ").strip().title(), "items": items}
                         for k, items in profile.skill_groups.items() if k not in skip],
        "include_languages": bool(settings.get("include_languages", True)),
        "section_order": order,
    }
    resume = build_resume(profile, draft, max_bullets)
    resume["section_order"] = order  # only the sections asked for, in that order
    if not settings.get("include_phone", False):
        phone = str(profile.personal.get("phone") or "").strip()
        resume["contact"] = [(text, href) for text, href in resume["contact"] if text != phone]
    return resume


def page_count(pdf: Path) -> int:
    return len(re.findall(rb"/Type\s*/Page[^s]", pdf.read_bytes()))


def write_general_resume(profile: Profile, default_page_size: str, max_bullets: int,
                         out: Path | None = None, page_size: str | None = None,
                         settings_path: Path = SETTINGS_PATH) -> tuple[Path, int, int]:
    """Render the PDF (and a Markdown copy). Returns (pdf path, pages, max_pages)."""
    settings = load_settings(settings_path)
    resume = build_general_resume(profile, settings, max_bullets)
    if out is None:
        out = ROOT / (settings.get("output") or f"applications/General_Resume/{_part(profile.full_name)}_Resume.pdf")
    out = Path(out)
    out.parent.mkdir(parents=True, exist_ok=True)
    render_resume_pdf(resume, out, page_size or settings.get("page_size") or default_page_size)
    out.with_suffix(".md").write_text(resume_markdown(resume), encoding="utf-8")
    return out, page_count(out), int(settings.get("max_pages") or 0)
