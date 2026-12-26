"""Bank/statement-format detection, shared by every entry point.

Kept apart from statement_service.py so the browser upload route and the
command-line parser identify a file the same way. Editing the
fingerprints in one place is the whole point — a second copy silently drifts.
"""

import re

# ───────────────────────────── bank detection ─────────────────────────────
# An upload says nothing about its bank, so the bank is read out of the file itself.
# Every fingerprint below is a string the corresponding parser already depends on.

# How much of a statement counts as its letterhead. Measured over real
# statements: genuine issuer names land by offset 114, the earliest payee trap
# at 375 — so 300 separates them with margin on both sides.
MASTHEAD = 300


def detect_csv_text(text: str) -> str | None:
    """`detect_csv` over the first 40 non-empty lines, for exports that print
    metadata rows before the table: some downloads open with a blank line and rows
    of account details before the header, so reading line 1 alone identifies
    nothing."""
    for line in [l for l in text.splitlines() if l.strip()][:40]:
        fmt = detect_csv(line)
        if fmt:
            return fmt
    return None


def detect_csv(header: str) -> str | None:
    h = header.lower()
    if "date started (utc)" in h and "total amount" in h:
        return "revolut_csv"
    if "action" in h and "ticker" in h and ("total" in h or "result" in h):
        return "trading212_csv"
    if "transferwise id" in h and "running balance" in h:
        return "wise_csv"
    return None


def _issuer_in(window: str, t: str, low: str) -> str | None:
    """Which bank's letterhead is this?

    `window` is the region searched for the ISSUER's own name. `t`/`low` stay
    whole-document, because the sub-checks below pick between two statement
    FORMATS of an issuer already identified (billing period, DEBIT/CREDIT
    layout) — those markers legitimately sit deep in the file.
    """
    if "american express" in window or "americanexpress." in window:
        if re.search(r"vom\s+\d{2}\.\d{2}\.\d{2}\s*bis", t) or (
            "gutschriften" in low and "belastungen" in low
        ):
            return "amex_de"
        # Activity export (the xlsx "aktivitaeten" download): no billing period
        # and no Gutschriften/Belastungen summary — German column headers only.
        if "transaktionsdetails" in low or ("beschreibung" in low and "betrag" in low):
            return "amex_de"
        if "statement period" in low or "£" in t:
            return "amex_uk"

    if "wise europe" in window or "wise.com" in window or "transferwise" in window:
        return "wise"

    return None


def detect_text(text: str) -> str | None:
    """Identify a statement from its extracted text.

    Matches on the ISSUER, read from the document's own letterhead — never on a
    bank name appearing anywhere in the file. A payee is a bank name in someone
    else's statement: a statement that names "Wise" nine times as a transfer
    counterparty was claimed as a Wise statement by a bare `"wise" in text`
    fingerprint, parsed 0 rows and reported the wrong bank. Same trap with "AMEX"
    on a card-repayment line.

    A 4000-char "head" was NOT tight enough to be a letterhead — it reaches well
    into the transaction rows. Measured over a set of real statements:
    every genuine issuer names itself by offset **114**, while the earliest payee
    trap is at **375** ("Sent money to AMERICAN EXPRESS EUROPE S.A." in a Wise
    statement). Wise statements were misdetected as `amex_de`, which
    files a statement onto the wrong account. Hence MASTHEAD.
    """
    t = text[:20000]
    low = t.lower()
    masthead = t[:MASTHEAD].lower()
    head = t[:4000].lower()

    fmt = _issuer_in(masthead, t, low)
    if fmt:
        return fmt

    # Revolut is the one issuer that does NOT sign its letterhead: the BUSINESS
    # statement leads with "Account statement / <company name>" and
    # only names Revolut in the small print ~900-1000 chars in. It gets the wide
    # window, but ONLY after every bank that identifies itself properly has had
    # its say — so a Revolut direct debit inside another bank's statement
    # can no longer claim the file.
    if "revolut" in head:
        return "revolut_md"

    # Structural fallbacks — no issuer name survived the PDF extraction.
    if re.search(r"\b(EUR|GBP|USD|PHP|BGN)[\s-]+(?:statement|Auszug)", t, re.I):
        return "wise"
    return None


FORMAT_LABEL: dict[str, str] = {
    "revolut_csv": "Revolut (CSV export)",
    "revolut_md": "Revolut (PDF statement)",
    "wise": "Wise",
    "wise_csv": "Wise (CSV export)",
    "amex_de": "American Express DE",
    "amex_uk": "American Express UK",
    "trading212_csv": "Trading 212",
}
