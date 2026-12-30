"""CV Studio's formatting engine (vendored unchanged in ai/cvstudio): its rule
modules, prompts and Word renderer, behind a few functions.

The engine's modules import each other by plain name, so their folder is put
on the module path here, once. Its renderer is a Node script (generate.js)
run as a child process with a time limit.
"""

from __future__ import annotations

import html
import io
import json
import os
import re
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path
from typing import Any

from . import cvstudio_blind_guard as blind_guard
from . import cvstudio_contacts as contacts
from . import cvstudio_phone, docx_repair
from . import cvstudio_shape as shape
from .providers.answers import UnreadableAnswerError, read_object

ROOT = Path(os.environ.get("HP_AI_CVSTUDIO_DIR") or Path(__file__).resolve().parents[2] / "cvstudio")
ENGINE = ROOT / "engine"
if str(ENGINE) not in sys.path:
    sys.path.insert(0, str(ENGINE))

import cvstudio_blind_mask as blind_mask  # type: ignore[import-not-found]  # noqa: E402
import cvstudio_cv_fidelity as fidelity  # type: ignore[import-not-found]  # noqa: E402
import cvstudio_cv_normalize as normal  # type: ignore[import-not-found]  # noqa: E402
import cvstudio_cv_reconcile as reconcile  # type: ignore[import-not-found]  # noqa: E402
import portable_pipeline as pipeline  # type: ignore[import-not-found]  # noqa: E402
from cvstudio_docx_extract import (  # type: ignore[import-not-found]  # noqa: E402
    _cv_bullet_match_key,
    _drawn_lists,
    _extract_docx_bullet_levels,
    _merge_bullet_level_lists,
)
from cvstudio_prompts import (  # type: ignore[import-not-found]  # noqa: E402
    BLIND_CANDIDATE_GENDER_NEUTRALIZATION_INSTRUCTION,
    BLIND_SYSTEM_PROMPT,
    CV_LANGUAGE_CORRECTION_INSTRUCTION,
    SYSTEM_PROMPT,
)

RENDER_TIMEOUT_SECONDS = 120

# The engine puts back jobs the AI missed from lines reading "dates | company |
# role": never from a line of contact details (a phone number's dash is not a
# range of dates). Both modules that read them, by the name each looks it up.
_job_rows = contacts.only_jobs(reconcile._extract_authoritative_work_rows)
reconcile._extract_authoritative_work_rows = _job_rows
fidelity._extract_authoritative_work_rows = _job_rows

# The engine's name rules, also read by the test that keeps Go's word lists equal to them.
NAME_RULES = blind_mask

# The base prompt's spelling line, replaced by the fuller instruction when
# language correction is chosen (as CV Studio does).
_TYPO_LINE = "- All text: fix spelling/typos silently, preserve everything else"


def parse_prompt(correct_language: bool) -> str:
    if not correct_language:
        return str(SYSTEM_PROMPT)
    if _TYPO_LINE not in SYSTEM_PROMPT:  # the vendored prompt changed: say so rather than guess
        raise RuntimeError("CV Studio's prompt no longer has its spelling line")
    return str(SYSTEM_PROMPT).replace(_TYPO_LINE, str(CV_LANGUAGE_CORRECTION_INSTRUCTION).strip())


def blind_prompt(neutral_gender: bool) -> str:
    """CV Studio's blind prompt, then HyPlug's structure and masking guardrails."""
    prompt = str(BLIND_SYSTEM_PROMPT)
    if neutral_gender:
        prompt += "\n\n" + str(BLIND_CANDIDATE_GENDER_NEUTRALIZATION_INSTRUCTION).strip()
    return prompt + blind_guard.GUARDRAILS


def without_pay(text: str) -> tuple[str, int]:
    """The CV's text without lines stating the candidate's own pay (expected
    or current salary), which must not reach the AI or the formatted CV;
    payroll duties and other figures stay. Returns the count removed."""
    out, removed = [], 0
    for line in text.split("\n"):
        if line.strip() and normal._cv_strip_pay_from_summary_counted([line])[1]:
            removed += 1
            continue
        out.append(line)
    return "\n".join(out), removed


def prepare_source(text: str) -> str:
    return str(pipeline.prepare_source(text))


def docx_bullet_levels(data: bytes) -> list[Any]:
    """The Word file's own list depth (bullets under bullets), when it is one."""
    try:
        levels = _extract_docx_bullet_levels(data)
    except Exception:  # noqa: BLE001 - a damaged file: the rules infer the depth instead
        return []
    return levels if isinstance(levels, list) else []


def merge_levels(*lists: list[Any]) -> list[Any]:
    return list(_merge_bullet_level_lists(*[x for x in lists if isinstance(x, list)]))


def settled_levels(cv: dict[str, Any], levels: list[Any]) -> list[Any]:
    """The depths as an outline within each list the CV draws (a role's lines
    from one heading to the next): its first line at the edge, no line more
    than a step deeper than the one above. The source's depths count from the
    source's own list, whose first line may have become a heading here: the
    points under it stood a step in below nothing."""
    given = {str(e["text"]): int(e["level"]) for e in merge_levels(levels)}
    drawn: dict[str, int] = {}
    for exp in cv.get("work_experiences") or []:
        for role in (exp.get("roles") or []) if isinstance(exp, dict) else []:
            for lines in _drawn_lists(role.get("bullets")) if isinstance(role, dict) else []:
                above: list[int] = []
                for key in map(_cv_bullet_match_key, lines):
                    depth = given.get(key, 0)
                    while above and depth <= above[-1]:
                        above.pop()
                    drawn[key] = max(drawn.get(key, 0), len(above))
                    above.append(depth)
    return [{"text": key, "level": level} for key, level in {**given, **drawn}.items() if key and level]


def after_parse(
    parsed: dict[str, Any], source: str, *, correct_language: bool, keep_source_summary: bool = False
) -> dict[str, Any]:
    """CV Studio's checks of the AI's reading. For a blind CV the CV's own
    About / Summary section is kept as written (CV Studio's blind mode): the
    blind step then anonymises those same bullets, one for one. Then HyPlug's
    own touches (cvstudio_shape): groups inside groups lifted out, so nothing
    under them is lost, a school's single finishing date kept, and the
    candidate's contact details taken out of all the template prints."""
    checked = dict(
        pipeline.postprocess_parse(
            parsed, source, preserve_source_summary=keep_source_summary, correct_language=correct_language
        )
    )
    if isinstance(checked.get("data"), dict):
        cvstudio_phone.no_phone_made_up(checked["data"], given=parsed, source=source)
        checked["data"] = contacts.swept(shape.shaped(checked["data"], source), source)
    return checked


# What CV Studio's /blind route sends before the CV's JSON.
BLIND_REQUEST = "Anonymise this parsed CV JSON:\n\n"


def prepare_blind(cv: dict[str, Any]) -> tuple[dict[str, Any], int]:
    """CV Studio's /blind preparation: the summary taken from an About /
    Summary group of skills when there is no other, then lines stating the
    candidate's pay removed from it before the AI sees it. Returns the
    prepared CV (the one the blind checks compare with) and the count removed."""
    prepared = dict(blind_mask._blind_prepare_summary_bullets(cv))
    removed = 0
    if isinstance(prepared.get("summary_bullets"), list):
        prepared["summary_bullets"], removed = normal._cv_strip_pay_from_summary_counted(
            prepared["summary_bullets"]
        )
    return prepared, int(removed)


def blind_request(prepared: dict[str, Any]) -> str:
    return BLIND_REQUEST + json.dumps(prepared, ensure_ascii=False)


def blind_refusal(exc: Exception) -> str | None:
    """CV Studio's own reason for refusing an anonymised answer (a fixed text,
    e.g. a summary bullet was lost), or None for any other error, whose text
    could quote the CV."""
    text = str(exc)
    if isinstance(exc, ValueError) and text.startswith("Blind CV "):
        return "CV Studio's blind checks stopped it: " + text
    return None


def after_blind(blinded: dict[str, Any], prepared: dict[str, Any]) -> dict[str, Any]:
    """CV Studio's five checks after the AI's anonymised answer, in its order,
    against the prepared CV it was given; around them HyPlug's guardrails
    (cvstudio_blind_guard): titles and dates the AI kept word for word as
    formatted, a word a mask cut in two given back ("Digital" never
    "[Company]gital"), jobs kept apart. Nothing the AI masked is copied back."""
    # Words a mask cut in two are given back before CV Studio's checks (so a
    # title matches again and its sub-headings are restored) and after them.
    answer = blind_guard.unglue(blind_guard.steady(blinded, prepared), prepared)
    checked = dict(pipeline.postprocess_blind(answer, prepared))
    return blind_guard.finish(blind_guard.unglue(checked, prepared))


def _work_bullets(cv: dict[str, Any]) -> list[str]:
    """Every role bullet of a CV in order (a group's bullets after its heading)."""
    out: list[str] = []
    for exp in cv.get("work_experiences") or []:
        if not isinstance(exp, dict):
            continue
        for role in exp.get("roles") or []:
            if not isinstance(role, dict):
                continue
            for item in role.get("bullets") or []:
                if isinstance(item, str):
                    out.append(item)
                elif isinstance(item, dict):
                    out.extend(sub for sub in item.get("bullets") or [] if isinstance(sub, str))
    return out


def blind_levels(levels: list[Any], prepared: dict[str, Any], blinded: dict[str, Any]) -> list[Any]:
    """The indent levels for a blind CV's bullets. Levels are looked up by a
    bullet's words, and blinding changes some of them ("Laureate" becomes
    "[Company]"), so each blinded bullet takes the level of the bullet it was
    made from (the blind step keeps them one for one). A bullet whose source
    had no level gets none, so a list is never half indented. The levels of
    every other bullet (skills, projects and the rest) are kept as they are."""
    by_key = {str(e.get("text")): e.get("level") for e in levels if isinstance(e, dict)}
    before, after = _work_bullets(prepared), _work_bullets(blinded)
    if len(before) != len(after):
        return list(levels)  # not one for one: the words still match where they were kept
    out: list[Any] = list(levels)
    for source, made in zip(before, after, strict=True):
        level = by_key.get(_cv_bullet_match_key(source))
        key = _cv_bullet_match_key(made)
        if key and level:
            out.append({"text": key, "level": level})
    return out


def render(
    data: dict[str, Any],
    *,
    alignment: str,
    bullet_levels: list[Any],
    identity: dict[str, Any] | None = None,
    earlier: bool = False,
) -> bytes:
    """The Word file, from CV Studio's renderer and template. A group inside a
    group (a CV formatted before HyPlug lifted them out) is lifted out here too:
    the renderer would print its name only. Contact details are swept once
    more, for a CV edited on the page or formatted before 1.254.5; a blind
    one's data no longer says whose they are, so ``identity`` does. earlier:
    one HyPlug cleans by itself (contacts.swept)."""
    prepared = pipeline.prepare_export(
        contacts.swept(shape.flat_groups(data), identity=identity, earlier=earlier),
        alignment=alignment,
        bullet_levels=bullet_levels,
    )
    with tempfile.TemporaryDirectory(prefix="hp-cvstudio-") as tmp:
        payload, output = Path(tmp) / "render-input.json", Path(tmp) / "cv.docx"
        payload.write_text(json.dumps(prepared, ensure_ascii=False), encoding="utf-8")
        done = subprocess.run(  # noqa: S603 - fixed program and script, our own files
            ["node", str(ENGINE / "generate.js"), str(payload), str(output)],  # noqa: S607 - node from PATH
            capture_output=True,
            timeout=RENDER_TIMEOUT_SECONDS,
            check=False,
        )
        if done.returncode != 0 or not output.exists():
            raise RuntimeError("CV Studio's renderer failed: " + done.stderr.decode(errors="replace")[-500:])
        # Valid by the schema, so Word opens it without "unreadable content".
        return docx_repair.repair(output.read_bytes())


def answer_json(text: str, *keys: str) -> dict[str, Any] | None:
    """The JSON object in an AI answer, known by its keys (read_object), or
    None when it cannot be read whole."""
    try:
        return read_object(text, *keys)
    except UnreadableAnswerError:
        return None


_PARAGRAPH = re.compile(rb"<w:p[ >].*?</w:p>", re.S)
_RUN_TEXT = re.compile(rb"<w:(?:t|delText|instrText)(?: [^>]*)?>([^<]*)</w:(?:t|delText|instrText)>")
_TARGET = re.compile(rb'Target="([^"]*)"')
_TAG = re.compile(rb"<[^>]*>")
_MAX_PART = 20_000_000


def word_text(docx: bytes) -> str:
    """A Word file's text as a reader sees it: each paragraph's runs joined
    (Word splits words across runs), its properties and every link's address."""
    out: list[str] = []
    with zipfile.ZipFile(io.BytesIO(docx)) as z:
        for info in z.infolist():
            if info.file_size > _MAX_PART:
                raise ValueError("a part of the Word file is too large")
            name, data = info.filename, z.read(info)
            if name.endswith(".rels"):
                out += [html.unescape(m.decode("utf-8", "replace")) for m in _TARGET.findall(data)]
            elif name.startswith("word/") and name.endswith(".xml"):
                for paragraph in _PARAGRAPH.findall(data):
                    out.append(
                        html.unescape(b"".join(_RUN_TEXT.findall(paragraph)).decode("utf-8", "replace"))
                    )
            elif name.endswith(".xml"):  # properties: author, title, company...
                out.append(html.unescape(_TAG.sub(b"\n", data).decode("utf-8", "replace")))
    return "\n".join(out)


def without_contacts(
    cv: dict[str, Any], source: str = "", identity: dict[str, Any] | None = None, *, earlier: bool = False
) -> dict[str, Any]:
    """A copy of the CV that shows no way to reach the candidate (cvstudio_contacts)."""
    return contacts.swept(cv, source, identity, earlier=earlier)


def contacts_left(
    docx: bytes,
    cv: dict[str, Any],
    source: str = "",
    identity: dict[str, Any] | None = None,
    *,
    earlier: bool = False,
) -> list[str]:
    """The ways to reach the candidate a finished Word file still shows
    anywhere (body, headers, footers, properties, links)."""
    return contacts.left_in(word_text(docx), cv, source, identity, earlier=earlier)


# What CV Studio's sweep puts in place of each kind of identity.
_SWEEP_MARKERS = (
    ("name", re.compile(r"the candidate", re.I)),
    ("email", re.compile(re.escape("[Email Redacted]"))),
    ("phone", re.compile(re.escape("[Phone Redacted]"))),
    ("link", re.compile(re.escape("[Link Redacted]"))),
)


def identity_left(docx: bytes, candidate: dict[str, Any]) -> list[str]:
    """What of the candidate's identity a finished blind Word file still
    shows, by CV Studio's own sweep: whatever it would still replace in the
    file's text (body, headers, footers, properties, links) is left in it,
    named by the marker the sweep would put there."""
    text = word_text(docx)
    swept = blind_mask._blind_scrub_candidate_identity({"text": text}, {"candidate": dict(candidate)})["text"]
    if swept == text:
        return []
    kinds = [
        kind for kind, marker in _SWEEP_MARKERS if len(marker.findall(swept)) > len(marker.findall(text))
    ]
    return kinds or ["details"]
