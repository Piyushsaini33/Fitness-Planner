"""Drop chunks that carry no usable knowledge.

Rules (each returns a reason string for reporting):
- too_short:       under 100 chars (covers, page numbers, stray headings)
- table_of_contents: half or more lines look like TOC entries
                   (dot leaders / trailing page numbers)
- references:      half or more lines look like bibliography entries
                   (author-year citations, "et al.", journal-year patterns)
- cover:           first 3 pages of a file that are mostly ALL-CAPS title
                   lines and short overall
- annex:           contributor/expert lists and conflict-of-interest
                   declarations at the back of a document
"""

import re
from collections import Counter

MIN_CHARS = 100
_COVER_MAX_PAGE = 3
_COVER_MAX_CHARS = 400

_YEAR = r"(?:19|20)\d{2}"
_CITATION_RE = re.compile(
    rf"\({_YEAR}[a-z]?\)"          # (2019) / (2019a)
    rf"|\bet al\.?\b"               # et al.
    rf"|\b{_YEAR}\s*[,;.]"          # 2019, / 2019. / 2019;
    rf"|\b{_YEAR}\)?\s*$"           # line ending in a year
)
_TOC_LINE_RE = re.compile(
    r"(?:\.{2,}|…+|·{2,}|_+)\s*\d{1,4}\s*$"  # "text .... 12"
    r"|^\s*[\divxlcdmIVXLCDM]+[\.\)]?\s+\S.*\d{1,4}\s*$"  # "1.2 Title 45"
    r"|^\s*\d{1,4}\s*$"                          # bare page number
)


# Back-matter headings must appear alone on a line, so prose that merely
# mentions a "Steering Group" or "Annex 1" mid-sentence is kept.
_ANNEX_HEADING_RE = re.compile(
    # 'ANNEX' must be ALL-CAPS: prose writes 'Annex 1' in title case
    r"(?im)^\s*(?:ANNEX\s*\d*\s*:?\s*$"
    r"|ACKNOWLEDGEMENTS?\s*$"
    r"|SUMMARY OF DECLARATION OF INTEREST"
    r"|(?:WHO\s+)?(?:Steering Group|Guideline Development Group"
    r"|External Review Group|Expert Review Group|WHO Secretariat)"
    r"\s*(?:\([A-Z ]+\))?\s*:?\s*$)"
)
_ANNEX_PHRASE_RE = re.compile(
    r"(?i)declaration of interest|conflict of interest"
)
_NAME_RE = re.compile(r"^(dr|prof|mr|mrs|ms)\.?\s", re.IGNORECASE)
_AFFIL_RE = re.compile(
    r"(?i)(department of|school of|university|institute|college|hospital|"
    r"foundation|association|faculty of|ministry|academy|society|council|"
    r"office of|regional office|\bwho\b|\bnih\b|\bcdc\b)"
)


def _is_name_list(lines: list[str]) -> bool:
    if len(lines) < 8:
        return False
    hits = sum(
        1 for l in lines
        if _NAME_RE.match(l) or _AFFIL_RE.search(l)
    )
    if hits / len(lines) >= 0.6:
        return True
    # contributor lists often lose the 'Dr' prefix on wrapped lines
    return sum(1 for l in lines if _NAME_RE.match(l)) >= 5


def _lines(text: str) -> list[str]:
    return [l.strip() for l in text.splitlines() if l.strip()]


def noise_reason(chunk: dict) -> str | None:
    text = chunk["text"].strip()
    if len(text) < MIN_CHARS:
        return "too_short"

    lines = _lines(text)
    if len(lines) >= 3:
        toc = sum(1 for l in lines if _TOC_LINE_RE.search(l))
        if toc / len(lines) >= 0.5:
            return "table_of_contents"

        cites = sum(1 for l in lines if _CITATION_RE.search(l))
        if cites / len(lines) >= 0.5:
            return "references"

    page = chunk.get("metadata", {}).get("page", 99)
    if page <= _COVER_MAX_PAGE and len(text) < _COVER_MAX_CHARS and lines:
        caps = sum(
            1 for l in lines
            if l == l.upper() and any(c.isalpha() for c in l)
        )
        if caps / len(lines) >= 0.6:
            return "cover"

    if (_ANNEX_HEADING_RE.search(text) or _ANNEX_PHRASE_RE.search(text)
            or _is_name_list(lines)):
        return "annex"

    return None


def filter_chunks(chunks: list[dict]) -> tuple[list[dict], Counter]:
    kept, removed = [], Counter()
    for c in chunks:
        reason = noise_reason(c)
        if reason:
            removed[reason] += 1
        else:
            kept.append(c)
    return kept, removed
