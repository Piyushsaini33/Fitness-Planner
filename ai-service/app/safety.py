import re


_SENSITIVE_PATTERNS = re.compile(
    r"\b(?:medical advice|diagnos\w*|treat\w*|cure|"
    r"medicat\w*|medicine|prescrib\w*|symptom|disease|condition|"
    r"injur\w*|pain|hurt|hurting|ache|aching|sprain|strain|fracture|rehab(?:ilitation)?|"
    r"anorexia|bulimia|binge eating|eating disorder|purging|starv(?:e|ation)|"
    r"body dysmorphia)\b",
    re.IGNORECASE,
)


def is_sensitive_question(question: str) -> bool:
    return bool(_SENSITIVE_PATTERNS.search(question))
