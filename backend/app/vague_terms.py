import re

VAGUE_TERMS: tuple[str, ...] = (
    "modern",
    "simple",
    "ASAP",
    "fast",
    "quickly",
    "quick",
    "clean",
    "tight",
    "user-friendly",
    "soon",
    "affordable",
    "scalable",
)

_CANONICAL_BY_LOWER: dict[str, str] = {term.lower(): term for term in VAGUE_TERMS}

# Ordered longest-first so compound terms and longer words match cleanly.
_ORDERED_PATTERN_TERMS: tuple[str, ...] = tuple(
    sorted(VAGUE_TERMS, key=len, reverse=True)
)

VAGUE_TERM_REGEX: re.Pattern[str] = re.compile(
    r"\b(?:" + "|".join(re.escape(term) for term in _ORDERED_PATTERN_TERMS) + r")\b",
    re.IGNORECASE,
)

FILLER_WORDS: frozenset[str] = frozenset(
    {
        "a",
        "an",
        "the",
        "this",
        "that",
        "these",
        "those",
        "it",
        "its",
        "we",
        "us",
        "our",
        "ours",
        "i",
        "me",
        "my",
        "you",
        "your",
        "yours",
        "they",
        "them",
        "their",
        "something",
        "anything",
        "everything",
        "things",
        "thing",
        "stuff",
        "one",
        "ones",
        "all",
        "any",
        "some",
        "both",
        "very",
        "really",
        "quite",
        "super",
        "pretty",
        "too",
        "so",
        "just",
        "only",
        "also",
        "even",
        "still",
        "much",
        "more",
        "most",
        "as",
        "possible",
        "and",
        "or",
        "but",
        "nor",
        "for",
        "yet",
        "of",
        "in",
        "on",
        "at",
        "to",
        "from",
        "by",
        "with",
        "about",
        "into",
        "onto",
        "up",
        "out",
        "over",
        "after",
        "before",
        "under",
        "around",
        "within",
        "without",
        "like",
        "is",
        "am",
        "are",
        "was",
        "were",
        "be",
        "been",
        "being",
        "have",
        "has",
        "had",
        "having",
        "do",
        "does",
        "did",
        "doing",
        "done",
        "will",
        "would",
        "shall",
        "should",
        "can",
        "could",
        "may",
        "might",
        "must",
        "need",
        "needs",
        "needed",
        "want",
        "wants",
        "wanted",
        "looking",
        "look",
        "looks",
        "make",
        "makes",
        "made",
        "keep",
        "keeps",
        "kept",
        "get",
        "gets",
        "got",
        "give",
        "let",
        "please",
        "ideally",
        "preferably",
        "hopefully",
    }
)


def find_vague_terms(text: str) -> list[str]:
    """Return canonical matched vague terms in order of first appearance (deduplicated)."""
    seen: set[str] = set()
    found: list[str] = []
    for match in VAGUE_TERM_REGEX.finditer(text):
        canonical = _CANONICAL_BY_LOWER[match.group(0).lower()]
        if canonical not in seen:
            seen.add(canonical)
            found.append(canonical)
    return found


def has_meaningful_content(quote: str) -> bool:
    """Return True if any non-vague, non-filler alphanumeric token remains."""
    # Remove whole-word vague terms first so hyphenated terms like "user-friendly"
    # are stripped as a single unit before splitting on punctuation.
    stripped = VAGUE_TERM_REGEX.sub(" ", quote)
    tokens = re.findall(r"[a-z0-9]+", stripped.lower())
    remaining = [token for token in tokens if token not in FILLER_WORDS]
    return len(remaining) > 0
