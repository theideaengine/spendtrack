#!/usr/bin/env python3
"""
HTTP wrapper around the SpendTrack statement parsers.

Lets the app accept a dropped file in the BROWSER (Transactions -> Import). This file
adds transport, bank detection and a receipt-photo reader to the statement parsers.

Deliberately imports `parse_statements` rather than reimplementing it: every parser
in there is validated against its statement's own printed totals, and each detection
rule in it was written after a real month of data went missing. A reimplementation
is how that happens again.

Endpoints
  GET  /health              -> {"ok": true, "engine": "<engine>", "ollamaUp": bool}
  POST /parse    (file)     -> parsed + reconciled statement rows
  POST /receipt  (file)     -> one transaction read off a receipt photo by a local VLM

Run:  uvicorn statement_service:app --host 0.0.0.0 --port 8000
"""
import asyncio
import base64
import concurrent.futures
import hmac
import io
import os
import re
import tempfile
import time
import zipfile
from typing import Any

import httpx
from fastapi import APIRouter, Depends, FastAPI, File, HTTPException, Request, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict

import parse_statements as P
from bank_detect import (  # detection lives in bank_detect.py (shared)
    FORMAT_LABEL,
    detect_csv_text,
    detect_text,
)

OLLAMA_URL = os.environ.get("OLLAMA_URL", "http://host.docker.internal:11434")
VLM_MODEL = os.environ.get("SPENDTRACK_VLM_MODEL", "qwen2.5vl:7b")
MAX_BYTES = 25 * 1024 * 1024
# Multipart framing on top of the file, allowed on the declared Content-Length.
FORM_OVERHEAD = 1024 * 1024


def _int_env(name: str, default: int) -> int:
    try:
        return max(1, int(os.environ.get(name, "")))
    except ValueError:
        return default


# Limits for untrusted uploads. A statement is tens of pages; a
# PDF far beyond that, or one that takes minutes to read, is refused instead of
# pinning the container's one CPU. The app aborts its own call after 120 s, so the
# parser answers a little earlier with the reason.
MAX_PDF_PAGES = _int_env("PARSER_MAX_PDF_PAGES", 300)
PARSE_TIMEOUT_S = _int_env("PARSER_PARSE_TIMEOUT_S", 110)
# Uploads per minute over /parse + /receipt together (one shared bucket: the only
# caller is the app).
RATE_PER_MIN = _int_env("PARSER_RATE_PER_MIN", 60)

# Which engine reads receipt images.
#   "ollama"     — local model (Ollama) on your own computer. No cap, no cost,
#                  nothing leaves the machine. The default for exactly that reason.
#   "openrouter" — OPT-IN, off by default. Sends each receipt image to
#                  openrouter.ai, a third-party service, with your own key
#                  (OPENROUTER_API_KEY). Free models have a daily request cap.
RECEIPT_ENGINE = os.environ.get("SPENDTRACK_RECEIPT_ENGINE", "ollama").lower()
OPENROUTER_MODEL = os.environ.get(
    "SPENDTRACK_OPENROUTER_MODEL", "google/gemma-4-31b-it:free"
)
OPENROUTER_KEY = os.environ.get("OPENROUTER_API_KEY", "")
OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions"

app = FastAPI(title="spendtrack-parser", docs_url=None, redoc_url=None)


# Bank detection now lives in bank_detect.py, imported above.


# ───────────────────────── Trading 212 conventions ─────────────────────────
# Deposits/withdrawals/buys/sells are internal movement, not spending — imported
# raw, one month of them reads as ~an amount of expenses. The convention below is the
# one applied here, so a Trading 212 import does not leave everything
# uncategorised.
#
# Order types: Trading 212 exports `Market`, `Limit`, `Stop` and `Stop limit`
# buys/sells. Every order type is a position change: a stop-loss sell
# must not vanish and leave the open cost overstated. Any buy or sell is a position
# change whatever the order type, dividends are income, and an action nobody has
# mapped is REPORTED (see `unknown`) instead of dropped.
def parse_trading212_csv(
    text: str, unknown: list[str] | None = None
) -> list[dict[str, Any]]:
    import csv as _csv

    rows: list[dict[str, Any]] = []
    for r in _csv.DictReader(io.StringIO(text.lstrip("﻿"))):
        action = (r.get("Action") or "").strip()
        # The export renamed `Time` to `Time (UTC)` at some point; reading only `Time`
        # would skip every row silently.
        date = (r.get("Time") or r.get("Time (UTC)") or r.get("Date") or "").strip()[:10]
        if not re.match(r"\d{4}-\d{2}-\d{2}$", date):
            if unknown is not None and any((v or "").strip() for v in r.values()):
                unknown.append(f"(no readable date) {action or '(blank action)'} {r.get('Total') or ''}")
            continue
        total = P.num(r.get("Total") or r.get("Total (EUR)") or "")
        if total is None or total == 0:
            continue
        ticker = (r.get("Ticker") or "").strip()
        result = (r.get("Result") or r.get("Result (EUR)") or "").strip()
        ccy = (r.get("Currency (Total)") or "EUR").strip().upper() or "EUR"
        a = action.lower()

        if a.startswith("deposit"):
            merch, amount, cat = "Deposit", abs(total), "transfers"
        elif a.startswith("withdrawal"):
            merch, amount, cat = "Withdrawal", -abs(total), "transfers"
        elif a.startswith("dividend"):
            # Before the buy/sell tests: "Dividend (Ordinary)" etc. are cash in.
            merch, amount, cat = f"Dividend {ticker}".strip(), abs(total), "other-income"
        elif re.search(r"\bbuy\b", a):
            # Label stays "Market buy" for every order type — /trading reads the
            # ticker back out of this exact prefix.
            merch, amount, cat = f"Market buy {ticker}".strip(), -abs(total), "transfers"
        elif re.search(r"\bsell\b", a):
            label = f"Market sell {ticker}".strip()
            if result:
                label = f"{label} (realised {result})"
            merch, amount, cat = label, abs(total), "transfers"
        elif "interest" in a:
            merch, amount, cat = "Interest on cash", abs(total), "other-income"
        elif "card debit" in a:
            merch, amount, cat = "Card debit", -abs(total), "fees"
        elif "card cost" in a:
            # "New card cost" — the fee for issuing the Trading 212 card.
            merch, amount, cat = "New card cost", -abs(total), "fees"
        else:
            if unknown is not None:
                unknown.append(f"{date} {action or '(blank action)'} {total}")
            continue
        rows.append({
            "Date": date, "Merchant": merch, "Amount": round(amount, 2),
            "Currency": ccy, "Category": cat,
        })
    return rows


# ───────────────────────────── file handling ─────────────────────────────
def strip_bom(data: bytes) -> bytes:
    """Some banks export PDFs with a UTF-8 BOM before %PDF-, which makes pdfminer report
    'No /Root object!' and skip the whole statement."""
    return data[3:] if data[:3] == b"\xef\xbb\xbf" else data


def pdf_to_markdown(path: str) -> str:
    from markitdown import MarkItDown

    return MarkItDown().convert(path).text_content


def unwrap_zip(data: bytes) -> tuple[bytes, str] | None:
    """Wise sometimes zips its statement. Return the first PDF/CSV inside.

    MAX_BYTES is checked against the UNCOMPRESSED size the zip declares — the
    upload cap only sees the compressed bytes, and a few MB of zeros inflates to
    gigabytes, which gets the container OOM-killed at its 1G limit."""
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as zf:
            for name in zf.namelist():
                if name.lower().endswith((".pdf", ".csv", ".md")):
                    if zf.getinfo(name).file_size > MAX_BYTES:
                        return None
                    return zf.read(name), name
    except Exception:
        return None
    return None


DATED_ROW = re.compile(
    r"(\d{1,2}[./]\d{1,2}[./]\d{2,4}|\d{4}-\d{2}-\d{2}|\d{1,2}\s+[A-Za-zÄÖÜäöü]{3})"
    r".*?\d[\d.,]*[.,]\d{2}"
)


def looks_like_receipt(text: str, pages: int) -> bool:
    """Distinguish an unrecognised RECEIPT from an unrecognised STATEMENT.

    Falling through to the vision model is safe for a one-page invoice and
    dangerous for a bank statement: the model would read a single number off a
    hundred-row document and report it confidently as one transaction. So the
    fall-through is gated on the shape of the document — few pages, few dated
    money rows. Anything statement-shaped raises the "which bank?" error instead,
    because a statement we cannot parse must fail loudly.
    """
    dated = len(DATED_ROW.findall(text))
    return pages <= 3 and dated < 8


def reconcile(rows: list[dict], totals: tuple | None) -> dict[str, Any]:
    """The check that makes this pipeline trustworthy: the parsed rows must add up
    to the totals the statement itself prints, to the cent. Amounts are compared as
    integer cents with no tolerance; no supported format rounds its printed totals."""
    out_c = sum(P.cents(-r["Amount"]) for r in rows if r["Amount"] < 0)
    in_c = sum(P.cents(r["Amount"]) for r in rows if r["Amount"] > 0)
    out_sum = out_c / 100
    in_sum = in_c / 100
    res: dict[str, Any] = {"out": out_sum, "in": in_sum, "checked": False, "ok": None}
    if totals and totals[0] is not None and totals[1] is not None:
        ok = out_c == P.cents(totals[0]) and in_c == P.cents(totals[1])
        res.update({
            "checked": True, "ok": ok,
            "statementOut": totals[0], "statementIn": totals[1],
            "detail": (f"out {out_sum} vs {totals[0]} | in {in_sum} vs {totals[1]} "
                       f"{'OK' if ok else '** MISMATCH **'}"),
        })
    else:
        res["detail"] = f"out {out_sum} | in {in_sum} (statement prints no totals)"
    return res


def ollama_up() -> bool:
    """Is Ollama answering? Informational only — see health()."""
    try:
        return httpx.get(f"{OLLAMA_URL}/api/tags", timeout=2.0).status_code == 200
    except Exception:
        return False


# Shared secret with the app (compose PARSER_TOKEN, header X-Parser-Token). The port is
# loopback-only, but without a token any local process could post uploads here.
# Fail-closed: no token configured → 503, missing/wrong → 401.
PARSER_TOKEN = os.environ.get("PARSER_TOKEN", "")


def _auth(request: Request) -> JSONResponse | None:
    if not PARSER_TOKEN:
        return JSONResponse({"error": "PARSER_TOKEN is not configured"}, status_code=503)
    presented = request.headers.get("x-parser-token", "")
    if not presented or not hmac.compare_digest(presented.encode(), PARSER_TOKEN.encode()):
        return JSONResponse({"error": "bad parser token"}, status_code=401)
    return None


def _declared_too_large(request: Request) -> JSONResponse | None:
    """Refuse on the DECLARED length, from the headers alone. A body with no declared
    length is refused too (411): every caller here sends one, and an undeclared body
    could only be capped after it had been spooled."""
    declared = request.headers.get("content-length")
    if declared is None:
        return JSONResponse({"error": "Content-Length required"}, status_code=411)
    try:
        size = int(declared)
    except ValueError:
        return JSONResponse({"error": "Bad Content-Length"}, status_code=400)
    if size > MAX_BYTES + FORM_OVERHEAD:
        return JSONResponse({"error": "File too large (25MB max)"}, status_code=413)
    return None


# Fixed one-minute window, in memory (one uvicorn process; resets on restart).
_RATE: dict[str, float] = {"start": 0.0, "count": 0.0}


def _rate_limited() -> JSONResponse | None:
    now = time.monotonic()
    if now - _RATE["start"] >= 60:
        _RATE["start"], _RATE["count"] = now, 0.0
    _RATE["count"] += 1
    if _RATE["count"] > RATE_PER_MIN:
        retry = max(1, int(60 - (now - _RATE["start"])))
        return JSONResponse({"error": "Too many uploads — try again in a minute"},
                            status_code=429, headers={"Retry-After": str(retry)})
    return None


# Paths anyone on loopback may call. Everything else needs the token.
OPEN_PATHS = {"/health"}


@app.middleware("http")
async def gate(request: Request, call_next):
    """Runs on the request HEADERS only, before FastAPI reads a byte of the body.

    The token and the size are checked here, not inside the handlers: a handler
    runs AFTER the multipart body has been parsed and spooled to /tmp, so a caller
    with no token could still make the parser take the whole upload. 503/401
    (token), 411/413 (declared size) and 429 (rate) all answer before any spooling.
    """
    denied = None
    if request.url.path not in OPEN_PATHS:
        denied = _auth(request)
        if denied is None and request.method in ("POST", "PUT", "PATCH"):
            denied = _declared_too_large(request) or _rate_limited()
    response = denied if denied is not None else await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    return response


def require_parser_token(request: Request) -> None:
    """Router-level guard: every route on `router` is authenticated by default, so a
    new route cannot forget the check. `gate` above has already refused a bad token
    before the body was read; this is the second lock, not the first."""
    denied = _auth(request)
    if denied is not None:
        raise HTTPException(status_code=denied.status_code, detail="parser token required")


router = APIRouter(dependencies=[Depends(require_parser_token)])


def pdf_page_count(path: str) -> int | None:
    """Pages in a PDF, or None when it cannot be opened (the caller's own read then
    reports why)."""
    try:
        import pdfplumber

        with pdfplumber.open(path) as pdf:
            return len(pdf.pages)
    except Exception:
        return None


# PDF reading runs here so a slow or hostile file can be given up on: the caller
# waits PARSE_TIMEOUT_S and answers 504. A thread cannot be killed, so the worker
# finishes on its own and removes its own temp file; two workers bound how much
# CPU abandoned reads can hold.
_PDF_POOL = concurrent.futures.ThreadPoolExecutor(max_workers=2, thread_name_prefix="pdf")


@app.get("/health")
def health() -> dict[str, Any]:
    # `ok` is about THIS service and is what the Docker healthcheck reads; statements
    # parse fine with Ollama down, so `ollamaUp` must never turn it false. It is here
    # so that a stopped Ollama shows up instead of receipts failing with no hint. No URLs, model names or key
    # state: the port is unauthenticated on loopback.
    return {"ok": True, "engine": RECEIPT_ENGINE, "ollamaUp": ollama_up()}


def _parse_pdf(data: bytes, name: str, warnings: list[str]):
    """Read one statement PDF. Returns a JSONResponse (an early answer: unreadable,
    unknown bank, too many pages, receipt fall-through) or `(rows, totals, fmt)`.

    Runs on a `_PDF_POOL` worker so `parse` can stop waiting for it; it owns its
    temp file and removes it itself, also when nobody is waiting any more."""
    rows: list[dict[str, Any]] = []
    totals = None
    fmt: str | None = None
    with tempfile.NamedTemporaryFile("wb", suffix=".pdf", delete=False) as fh:
        fh.write(data)
        tmp = fh.name
    try:
        pages = pdf_page_count(tmp)
        if pages is not None and pages > MAX_PDF_PAGES:
            return JSONResponse(
                {"error": f"This PDF has {pages} pages — the limit is {MAX_PDF_PAGES}.",
                 "hint": "Upload one statement per file."},
                status_code=413)
        try:
            md = pdf_to_markdown(tmp)
        except Exception as e:
            return JSONResponse(
                {"error": f"Could not read the PDF: {str(e)[:120]}"}, status_code=422)

        fmt = detect_text(md)
        if fmt is None:
            # markitdown flattens some layouts; the word-cluster view often
            # still carries the bank name.
            try:
                fmt = detect_text("\n".join(P.reconstruct_pdf_lines(tmp)))
            except Exception:
                fmt = None
        if fmt is None:
            if looks_like_receipt(md, pages if pages is not None else 1):
                # A one-page invoice, not a bank export. Hand it to the
                # receipt reader rather than erroring — this is what people
                # drop most often.
                return JSONResponse({
                    "format": None, "label": None, "account": None, "rows": [],
                    "fallback": "receipt", "source": name,
                })
            return JSONResponse(
                {"error": "Could not tell which bank this statement is from.",
                 "hint": "Revolut, Amex DE/UK and Wise are recognised."},
                status_code=422)

        if fmt in ("revolut_md", "amex_de", "amex_uk", "wise"):
            parser = {"revolut_md": P.parse_revolut, "amex_de": P.parse_amex_de,
                      "amex_uk": P.parse_amex_uk, "wise": P.parse_wise}[fmt]
            try:
                # Amex UK is read by position on the page: the flat text loses the line order of
                # some of its layouts and mixes the pounds up with the foreign amounts.
                rows, totals = parser("\n".join(P.amex_uk_lines(tmp)) if fmt == "amex_uk" else md)
            except ValueError as e:
                # e.g. Amex without its billing-period line: the parser refuses
                # to guess a year. That is a 422 with the reason, not a 500.
                return JSONResponse(
                    {"error": f"{FORMAT_LABEL.get(fmt, fmt)}: {str(e)[:160]}", "format": fmt},
                    status_code=422)
    finally:
        os.unlink(tmp)
    return rows, totals, fmt


# A plain `def` on purpose: FastAPI runs it on a worker thread, so a long statement
# no longer blocks the event loop — /health (the Docker healthcheck) keeps answering
# while a PDF is being read. An `async def` around blocking parsers would let one
# slow file flap the container to unhealthy.
@router.post("/parse")
def parse(file: UploadFile = File(...)) -> JSONResponse:
    data = file.file.read()
    if not data:
        return JSONResponse({"error": "Empty file"}, status_code=400)
    if len(data) > MAX_BYTES:
        return JSONResponse({"error": "File too large (25MB max)"}, status_code=413)

    name = file.filename or "upload"
    if name.lower().endswith(".zip"):
        inner = unwrap_zip(data)
        if not inner:
            return JSONResponse({"error": "Zip contained no PDF or CSV"}, status_code=422)
        data, name = inner

    data = strip_bom(data)
    lower = name.lower()
    warnings: list[str] = []
    rows: list[dict[str, Any]] = []
    totals = None
    fmt: str | None = None
    unknown_actions: list[str] = []

    # ── CSV / text ──
    if not lower.endswith(".pdf") and data[:4] != b"%PDF":
        try:
            text = data.decode("utf-8-sig")
        except UnicodeDecodeError:
            text = data.decode("latin-1")
        fmt = detect_csv_text(text)

        if fmt in ("revolut_csv", "wise_csv"):
            # Both native exports carry a running balance, so both get the
            # balance-chain replay - the strongest check in the pipeline.
            csv_parser = P.parse_wise_csv if fmt == "wise_csv" else P.parse_revolut_csv
            with tempfile.NamedTemporaryFile("w", suffix=".csv", delete=False,
                                             encoding="utf-8", newline="") as fh:
                fh.write(text)
                tmp = fh.name
            try:
                rows, chain_ok = csv_parser(tmp)
            except ValueError as e:
                return JSONResponse(
                    {"error": f"{FORMAT_LABEL[fmt]}: {str(e)[:160]}", "format": fmt},
                    status_code=422)
            finally:
                os.unlink(tmp)
            chain = {True: "balance-chain OK", False: "** BALANCE-CHAIN MISMATCH **",
                     None: "(no balance data)"}[chain_ok]
            out_sum = sum(P.cents(-r["Amount"]) for r in rows if r["Amount"] < 0) / 100
            in_sum = sum(P.cents(r["Amount"]) for r in rows if r["Amount"] > 0) / 100
            return JSONResponse({
                "format": fmt, "label": FORMAT_LABEL[fmt],
                "rows": list(rows),
                "validation": {"checked": chain_ok is not None, "ok": chain_ok,
                               "out": out_sum, "in": in_sum,
                               "chainBreak": getattr(rows, "chain_break", None),
                               "detail": f"out {out_sum} | in {in_sum} | {chain}"},
                "warnings": warnings, "source": name,
            })

        if fmt == "trading212_csv":
            rows = parse_trading212_csv(text, unknown_actions)
            if unknown_actions:
                warnings.append(
                    f"Trading 212: {len(unknown_actions)} row(s) with an action this "
                    "parser does not know were NOT imported — " + "; ".join(unknown_actions[:10])
                )
            warnings.append(
                "Trading 212: deposits, withdrawals, buys and sells are tagged Transfers "
                "(internal movement, not spending) — only interest and card fees count."
            )

        else:
            # Not one of the known bank exports. The app's own CSV importer handles
            # generic files, so hand it back rather than guessing.
            return JSONResponse({
                "format": None, "label": None, "account": None, "rows": [],
                "fallback": "generic-csv", "source": name,
                "warnings": ["Unrecognised CSV layout — using the generic column mapper."],
            })

    # ── PDF ──
    else:
        pdf_warnings: list[str] = []
        future = _PDF_POOL.submit(_parse_pdf, data, name, pdf_warnings)
        try:
            outcome = future.result(timeout=PARSE_TIMEOUT_S)
        except concurrent.futures.TimeoutError:
            future.cancel()  # only helps if it had not started; a running read ends on its own
            return JSONResponse(
                {"error": f"Reading this PDF took longer than {PARSE_TIMEOUT_S} s and was given up.",
                 "hint": "Nothing was imported. Try the bank's CSV export, or a shorter statement."},
                status_code=504)
        if isinstance(outcome, JSONResponse):
            return outcome
        rows, totals, fmt = outcome
        warnings.extend(pdf_warnings)

    # A file that exists but yields nothing is an ERROR, not an empty month. This
    # exact shape (a German-language Wise download) lost 53 rows
    # while printing a clean run.
    if not rows and totals and not any(totals):
        # The statement itself says that nothing was spent or paid in.
        return JSONResponse({
            "error": (f"{FORMAT_LABEL.get(fmt, fmt)}: this statement lists no transactions, and its "
                      "printed totals are 0.00. There is nothing to import."),
            "format": fmt,
        }, status_code=422)
    if not rows:
        return JSONResponse({
            "error": (f"Recognised this as {FORMAT_LABEL.get(fmt, fmt)} but parsed 0 "
                      "transactions. That is a parser failure, not an empty statement — "
                      "do not treat it as nothing to import."),
            "format": fmt,
        }, status_code=422)

    for r in rows:
        r.setdefault("Source", name)

    validation = reconcile(rows, totals)
    # A statement without printed totals may still print a running balance (Wise PDF). Then the
    # balance chain is the check: broken means refused, exactly as for the CSV exports.
    chain_ok = getattr(rows, "chain_ok", None)
    if totals is None and chain_ok is not None:
        chain = "balance-chain OK" if chain_ok else "** BALANCE-CHAIN MISMATCH **"
        validation.update({
            "checked": True, "ok": chain_ok,
            "chainBreak": getattr(rows, "chain_break", None),
            "detail": f"out {validation['out']} | in {validation['in']} | {chain}",
        })
    if totals is None and fmt in ("revolut_md", "amex_de", "amex_uk"):
        # These statements always print their totals. When the reader cannot find that line the
        # layout has changed, and rows may be missing as well: refused, not imported unchecked.
        validation.update({
            "checked": True, "ok": False,
            "detail": validation["detail"] + " | ** TOTALS LINE NOT FOUND - nothing to check the rows against **",
        })
    if unknown_actions:
        # Rows the parser could not classify are missing from `rows`, so the
        # verdict must say so — a clean-looking result with money left out is the
        # failure this whole service exists to prevent. Money left out means refused.
        validation["checked"] = True
        validation["ok"] = False
        validation["unknownActions"] = unknown_actions
        validation["detail"] += (f" | ** {len(unknown_actions)} UNKNOWN ACTION ROW(S) "
                                 "NOT IMPORTED **")

    return JSONResponse({
        "format": fmt, "label": FORMAT_LABEL.get(fmt, fmt),
        "rows": rows,
        "validation": validation, "warnings": warnings, "source": name,
    })


# ───────────────────────────── receipt reader ─────────────────────────────
RECEIPT_SYSTEM = (
    "You read receipts and invoices and return STRICT JSON only. No prose, no code "
    "fences. If a field is not visible on the receipt, use null — never invent a value."
)

RECEIPT_PROMPT = """Read this receipt or invoice and return JSON with exactly these keys:

{"vendor": string|null,        // the shop or company name as printed
 "date": string|null,          // ISO yyyy-mm-dd, the transaction date
 "amount": number|null,        // the TOTAL actually paid, as a positive number
 "currency": string|null,      // 3-letter code, e.g. EUR, GBP, BGN, USD
 "type": "EXPENSE"|"INCOME",
 "note": string|null,          // what was bought, one short line
 "confidence": number}         // 0.0-1.0, how sure you are of amount and date

Rules:
- amount is the grand total paid, NOT a subtotal, NOT the VAT line, NOT a single item.
- If part of the bill was paid, take the part actually paid NOW, not the full bill.
  A line like "amount due now", "deposit", "part payment", "Anzahlung", "jetzt
  fällig", "дължимо сега" is the amount; the invoice total above it is NOT.
- Where a tip, discount or cash rounding changes the figure, take the FINAL line
  ("grand total", "amount due", "zu zahlen", "за плащане"), not the line above it.
- currency is the currency the card or cash was actually charged in — the one
  attached to the payable line. A receipt often ALSO prints an approximate
  conversion ("≈ €4.60", "approx.", a rate like 1.95583). That converted figure is
  NOT the amount and its currency is NOT the currency. Ignore it entirely.
- Read the year from the receipt. If the year is unclear, still return the day and
  month with the year you can best read — do not guess a year from memory.
- A refund or credit note is type INCOME; everything else is EXPENSE.
- confidence must be LOWER than 0.7 whenever the total, the date or the currency is
  blurred, cropped, ambiguous or inferred rather than plainly legible.
- Return the JSON object and nothing else."""


# A receipt prints its currency as a symbol or a local word, and the model echoes
# what it sees. Passing that straight through stored "LV" and "€" as currency codes.
CCY_ALIASES = {
    "€": "EUR", "EUR": "EUR", "EURO": "EUR", "EUROS": "EUR",
    "£": "GBP", "GBP": "GBP", "POUND": "GBP", "STERLING": "GBP",
    "$": "USD", "USD": "USD", "US$": "USD",
    "ЛВ": "BGN", "LV": "BGN", "LEV": "BGN", "ЛЕВА": "BGN", "BGN": "BGN",
    "CHF": "CHF", "PHP": "PHP", "RON": "RON", "PLN": "PLN", "CZK": "CZK",
}


def coerce_date(value: Any) -> str | None:
    """Normalise whatever date the model echoed off the receipt to ISO.

    Receipts print 12/07/2026 and 12.05.2026, and the model reports what it sees.
    Demanding ISO threw those away, so a model that had READ the date correctly
    scored zero on dates — the benchmark blamed the model for a defect in here.

    Day-first when ambiguous, as in most countries. A US receipt (month first) needs a look.
    """
    if not isinstance(value, str):
        return None
    s = value.strip()
    m = re.match(r"^(\d{4})-(\d{1,2})-(\d{1,2})", s)
    if m:
        y, mo, dy = (int(x) for x in m.groups())
    else:
        m = re.match(r"^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})", s)
        if not m:
            return None
        dy, mo, y = (int(x) for x in m.groups())
        if y < 100:
            y += 2000
        # Unambiguously month-first only when the first field cannot be a day.
        if dy > 12 and mo <= 12:
            pass
        elif mo > 12 and dy <= 12:
            dy, mo = mo, dy
    import datetime

    if not 2000 <= y <= 2099:
        return None
    try:
        # Calendar-valid, not merely in range: 31/02 must not reach the database.
        return datetime.date(y, mo, dy).isoformat()
    except ValueError:
        return None


class ReceiptReply(BaseModel):
    """What pass 1 may say. Unknown keys are dropped, wrong types are a ValueError
    (pydantic's ValidationError subclasses it) instead of a silent `.get()`."""
    model_config = ConfigDict(extra="ignore")
    vendor: str | None = None
    date: str | int | None = None
    amount: float | str | None = None
    currency: str | None = None
    type: str | None = None
    note: str | None = None
    confidence: float | str | None = None


class AmountLine(BaseModel):
    model_config = ConfigDict(extra="ignore")
    label: str | None = None
    amount: float | str | None = None
    currency: str | None = None


class AmountLinesReply(BaseModel):
    """What pass 2 may say: every labelled amount, the choice is made in code."""
    model_config = ConfigDict(extra="ignore")
    lines: list[AmountLine] = []


def coerce_receipt(raw: str) -> dict[str, Any]:
    """Pull the JSON object out of whatever the model returned."""
    m = re.search(r"\{.*\}", raw, re.S)
    if not m:
        raise ValueError(f"model returned no JSON: {raw[:200]}")
    d = ReceiptReply.model_validate_json(m.group(0)).model_dump()

    amount = d.get("amount")
    if isinstance(amount, str):
        amount = P.num(amount)
    if amount is not None:
        amount = abs(round(float(amount), 2))

    date = coerce_date(d.get("date"))

    ccy = d.get("currency")
    if isinstance(ccy, str):
        key = ccy.strip().upper()
        ccy = CCY_ALIASES.get(key) or CCY_ALIASES.get(key[:3]) or (
            key[:3] if re.fullmatch(r"[A-Z]{3}", key[:3]) else None)

    ttype = str(d.get("type") or "EXPENSE").upper()
    if ttype not in ("EXPENSE", "INCOME"):
        ttype = "EXPENSE"

    conf = d.get("confidence")
    try:
        conf = max(0.0, min(1.0, float(conf)))
    except (TypeError, ValueError):
        conf = None

    return {
        "vendor": (d.get("vendor") or None),
        "date": date,
        "amount": amount,
        "currency": ccy,
        "type": ttype,
        "note": (d.get("note") or None),
        "confidence": conf,
    }


# ── Pass 2: read the labels, decide in code ────────────────────────────────
# The model reads text almost perfectly on clean receipts but picks the WRONG line when several totals compete
# — it can return the invoice total instead of the amount actually paid. So
# the model is asked only to transcribe every labelled amount, and the choice of
# which one is payable is made here, by rule. Reading is what it is good at;
# choosing is what it is bad at.
AMOUNT_LINES_PROMPT = """List EVERY labelled money amount printed on this receipt.

Return STRICT JSON only:
{"lines": [{"label": string, "amount": number, "currency": string}]}

- label = the text printed next to the amount, copied exactly as it appears.
- Include every one: subtotal, VAT/tax, discount, tip, rounding, service charge,
  invoice total, total, grand total, amount due, amount due now, deposit, balance,
  and any approximate currency conversion.
- Do NOT include per-item line prices, only labelled totals and adjustments.
- Do NOT decide which one was paid. Just transcribe them all.
- JSON only."""

# Highest priority first. The first pattern that matches a label wins, so a
# part-payment beats a grand total, which beats a plain total.
PAYABLE_PRIORITY: list[tuple[str, str]] = [
    # "deposit" on its own is NOT a payment instruction — on a letting invoice it
    # is an ITEM ("Security Deposit £500"), and matching it bare picked that item
    # over the real "AMOUNT DUE NOW (deposit) £368.27". A deposit word only counts
    # when it sits next to a pay/due/now word.
    ("due_now", r"due\s*now|now\s*due|payable\s*now|amount\s*payable|part\s*payment|"
                r"anzahlung|jetzt\s*f[äa]llig|acconto|дължимо\s*сега|"
                r"πληρωτ[έε]ο\s*τ[ώω]ρα|"
                r"(?:deposit|задатък|προκαταβολ[ήη])\s*(?:due|now|payable|to\s*pay)|"
                r"(?:due|now|payable|pay|платимо)\s*(?:deposit|задатък|προκαταβολ[ήη])"),
    ("grand",   r"grand\s*total|amount\s*due|total\s*due|zu\s*zahlen|gesamtbetrag|"
                r"endbetrag|за\s*плащане|общо\s*за\s*плащане|τελικ[όο]\s*σ[ύυ]νολο|"
                r"πληρωτ[έε]ο"),
    ("total",   r"^total$|^total\b|gesamt|summe|^общо|^сума|^σ[ύυ]νολο"),
]

# Labels that are NEVER the payable figure, however prominently they are printed.
NEVER_PAYABLE = re.compile(
    r"subtotal|sub\s*total|zwischensumme|net\b|netto|междинна|υποσ[ύυ]νολο|"
    r"vat|tax|mwst|ust\b|ддс|φπα|"
    r"discount|rabatt|отстъпка|[έε]κπτωση|"
    r"tip|trinkgeld|бакшиш|φιλοδ[ώω]ρημα|"
    r"round|rundung|закръгляне|στρογγυλοπο[ίι]ηση|"
    r"change|wechselgeld|ресто|"
    r"balance\s*(remaining|due\s*on|on\s*completion)|restbetrag|"
    r"approx|≈|conversion|курс|umrechnung",
    re.I,
)


def clean_lines(lines: list[dict]) -> list[dict]:
    """Pass-2 lines as {label, amount: float, currency} — for the app's split prefill.

    A string amount ("9,08") is parsed like the statement parsers do; a line with no
    label or no readable amount is dropped. The sign is kept (a discount stays
    negative); the app decides which lines are items.
    """
    out: list[dict] = []
    for ln in lines or []:
        label = str(ln.get("label") or "").strip()
        amt = ln.get("amount")
        if isinstance(amt, str):
            amt = P.num(amt)
        if amt is None or not label:
            continue
        try:
            amt = round(float(amt), 2)
        except (TypeError, ValueError):
            continue
        ccy = ln.get("currency")
        out.append({"label": label[:120], "amount": amt,
                    "currency": ccy.strip().upper()[:8] if isinstance(ccy, str) else None})
    return out


def choose_payable(lines: list[dict]) -> dict | None:
    """Pick the amount actually paid from transcribed label/amount pairs."""
    cands = []
    for idx, ln in enumerate(lines or []):
        label = str(ln.get("label") or "").strip()
        amt = ln.get("amount")
        if isinstance(amt, str):
            amt = P.num(amt)
        if amt is None or not label:
            continue
        try:
            amt = abs(round(float(amt), 2))
        except (TypeError, ValueError):
            continue
        if amt == 0 or NEVER_PAYABLE.search(label):
            continue
        for rank, (name, pat) in enumerate(PAYABLE_PRIORITY):
            if re.search(pat, label, re.I):
                cands.append((rank, -idx, name, amt, ln.get("currency"), label))
                break
    if not cands:
        return None
    # Rank first; on a tie the LATER line wins, because totals are printed after
    # the items they total.
    cands.sort(key=lambda c: (c[0], c[1]))
    rank, _neg_idx, name, amt, ccy, label = cands[0]
    return {"amount": amt, "currency": ccy, "label": label, "rule": name}


class EngineError(Exception):
    def __init__(self, message: str, status: int = 502, hint: str | None = None):
        super().__init__(message)
        self.message = message
        self.status = status
        self.hint = hint


async def read_via_ollama(data: bytes, prompt: str = RECEIPT_PROMPT,
                          system: str | None = RECEIPT_SYSTEM) -> tuple[str, str]:
    """Local model (Ollama). No quota, no cost, image never leaves your computer."""
    payload = {
        "model": VLM_MODEL,
        "prompt": prompt,
        "images": [base64.b64encode(data).decode("ascii")],
        "stream": False,
        "format": "json",
        # Ollama defaults to a 4096-token context. A full-page invoice rendered
        # above ~150 dpi overflows it and the request fails outright with
        # "request (4181 tokens) exceeds the available context size (4096)",
        # which surfaces as an unexplained 400 on exactly the biggest photos.
        "options": {"temperature": 0, "num_ctx": 8192},
    }
    if system:
        payload["system"] = system
    try:
        async with httpx.AsyncClient(timeout=300) as client:
            r = await client.post(f"{OLLAMA_URL}/api/generate", json=payload)
    except httpx.HTTPError as e:
        raise EngineError(
            f"Local vision model unreachable at {OLLAMA_URL}: {str(e)[:120]}",
            503,
            f"Is Ollama running? `ollama serve`, then `ollama pull {VLM_MODEL}`",
        )
    if r.status_code != 200:
        raise EngineError(f"Vision model error {r.status_code}: {r.text[:200]}")
    return r.json().get("response", ""), VLM_MODEL


async def read_via_openrouter(data: bytes, prompt: str = RECEIPT_PROMPT,
                              system: str | None = RECEIPT_SYSTEM) -> tuple[str, str]:
    """OPT-IN, off unless SPENDTRACK_RECEIPT_ENGINE=openrouter. Sends the receipt
    image to openrouter.ai with your own key. Free models have a daily cap."""
    if not OPENROUTER_KEY:
        raise EngineError(
            "OpenRouter engine selected but OPENROUTER_API_KEY is not set.",
            503,
            "Add OPENROUTER_API_KEY to ./.env, then "
            "`docker compose up -d parser`.",
        )
    b64 = base64.b64encode(data).decode("ascii")
    payload = {
        "model": OPENROUTER_MODEL,
        "temperature": 0,
        "messages": ([{"role": "system", "content": system}] if system else []) + [
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": prompt},
                    {
                        "type": "image_url",
                        "image_url": {"url": f"data:image/png;base64,{b64}"},
                    },
                ],
            },
        ],
    }
    try:
        async with httpx.AsyncClient(timeout=180) as client:
            r = await client.post(
                OPENROUTER_URL,
                json=payload,
                headers={"Authorization": f"Bearer {OPENROUTER_KEY}"},
            )
    except httpx.HTTPError as e:
        raise EngineError(f"OpenRouter unreachable: {str(e)[:120]}", 503)
    if r.status_code == 429:
        raise EngineError(
            "OpenRouter is rate-limited for this key. Switch to the local engine "
            "or wait for the limit to reset.",
            429,
            "SPENDTRACK_RECEIPT_ENGINE=ollama uses the local model, which has no cap.",
        )
    if r.status_code != 200:
        raise EngineError(f"OpenRouter error {r.status_code}: {r.text[:200]}")
    body = r.json()
    try:
        return body["choices"][0]["message"]["content"], OPENROUTER_MODEL
    except (KeyError, IndexError):
        raise EngineError(f"Unexpected OpenRouter response: {str(body)[:200]}")


def render_pdf_first_page(data: bytes) -> bytes:
    """Page 1 of a PDF receipt as PNG bytes. Blocking — call it off the event loop."""
    import pdfplumber

    with tempfile.NamedTemporaryFile("wb", suffix=".pdf", delete=False) as fh:
        fh.write(strip_bom(data))
        tmp = fh.name
    try:
        with pdfplumber.open(tmp) as pdf:
            img = pdf.pages[0].to_image(resolution=150)
            buf = io.BytesIO()
            img.original.save(buf, format="PNG")
            return buf.getvalue()
    finally:
        os.unlink(tmp)


@router.post("/receipt")
async def receipt(file: UploadFile = File(...)) -> JSONResponse:
    data = await file.read()
    if not data:
        return JSONResponse({"error": "Empty file"}, status_code=400)
    if len(data) > MAX_BYTES:
        return JSONResponse({"error": "File too large (25MB max)"}, status_code=413)

    name = (file.filename or "receipt").lower()
    # A PDF receipt is rendered to an image first — the VLM reads pixels, and a
    # scanned invoice has no text layer to extract anyway.
    if name.endswith(".pdf") or data[:4] == b"%PDF":
        # Rendering is blocking work: on a worker thread, with a time limit, so the
        # event loop (and /health) stays free. asyncio.TimeoutError lands in the
        # except below like any other unreadable PDF.
        try:
            data = await asyncio.wait_for(
                run_in_threadpool(render_pdf_first_page, data), timeout=PARSE_TIMEOUT_S)
        except Exception as e:
            return JSONResponse(
                {"error": f"Could not render the PDF receipt: {str(e)[:120]}"},
                status_code=422)

    # The engine comes from the environment ONLY. A per-request override let any
    # local process send a receipt off the box on a port that has no auth.
    engine = RECEIPT_ENGINE
    read = read_via_openrouter if engine == "openrouter" else read_via_ollama
    try:
        raw, used_model = await read(data)
    except EngineError as e:
        return JSONResponse({"error": e.message, "hint": e.hint}, status_code=e.status)

    try:
        parsed = coerce_receipt(raw)
    except Exception as e:
        return JSONResponse(
            {"error": f"Could not read a transaction off that image: {str(e)[:160]}"},
            status_code=422)

    if parsed["amount"] is None:
        return JSONResponse(
            {"error": "No total found on that receipt — enter it by hand.",
             "partial": parsed}, status_code=422)

    # Pass 2 — transcribe every labelled amount, then choose by rule. This is what
    # gets a part-payment right: pass 1 reads the loudest number, this reads the
    # labels. A disagreement between the two is the only honest uncertainty signal
    # available, since the model's own `confidence` never tracked correctness.
    # Retried once: the transcription is not deterministic even at temperature 0.
    # A real invoice whose GESAMTPREIS line the model listed on one run was simply
    # absent on the next, which silently removed the cross-check while looking
    # exactly like a receipt that has no total to check.
    picked = None
    lines_out: list[dict] = []
    for attempt in range(2):
        try:
            raw2, _ = await read(data, AMOUNT_LINES_PROMPT, None)
            m2 = re.search(r"\{.*\}", raw2, re.S)
            if m2:
                lines_out = [ln.model_dump() for ln in AmountLinesReply.model_validate_json(m2.group(0)).lines]
                picked = choose_payable(lines_out)
        except (EngineError, ValueError, TypeError) as e:
            parsed["passTwoError"] = str(e)[:120]
        if picked:
            break

    # Every labelled amount pass 2 transcribed — the app's split editor turns
    # the item lines into parts ("prefill from receipt"). Read-only data; the
    # payable choice above is unaffected.
    parsed["lines"] = clean_lines(lines_out)
    parsed["agrees"] = None
    if picked:
        parsed["labelled"] = {"amount": picked["amount"], "label": picked["label"],
                              "rule": picked["rule"]}
        agrees = abs(picked["amount"] - (parsed["amount"] or 0)) < 0.005
        parsed["agrees"] = agrees
        if not agrees:
            # Trust the labelled read: it is the one that looked at what the line
            # is CALLED rather than how big it is printed.
            parsed["passOneAmount"] = parsed["amount"]
            parsed["amount"] = picked["amount"]
            if isinstance(picked.get("currency"), str):
                key = picked["currency"].strip().upper()
                parsed["currency"] = (CCY_ALIASES.get(key)
                                      or CCY_ALIASES.get(key[:3]) or parsed["currency"])

    parsed["model"] = used_model
    parsed["engine"] = engine
    return JSONResponse(parsed)


# After the route definitions: include_router copies the routes registered so far.
app.include_router(router)
