"""Bank statements to rows (Date, Merchant, Amount, Currency). Amount is signed: negative = money out.

Used by statement_service.py, which checks every result against the totals the statement prints itself.
"""
import os
import re

MONTHS = {m: i for i, m in enumerate(
    ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"], 1)}

# Wise renders the statement in whatever UI language was active at download time.
# A German download ("EUR-Auszug", "14. Juli 2031") parsed to ZERO rows against the
# English-only patterns and reported a clean run — a whole month vanished silently.
MONTHS_DE = {"Jan":1,"Feb":2,"Mär":3,"Mrz":3,"Mar":3,"Apr":4,"Mai":5,"Jun":6,
             "Jul":7,"Aug":8,"Sep":9,"Okt":10,"Oct":10,"Nov":11,"Dez":12,"Dec":12}


def to_iso(d):
    """'12 Feb 2026' -> '2026-02-12' ; '14. Juli 2031' -> '2031-07-14' ; 'Jun 6, 2026' -> '2026-06-06'.

    The third form is Revolut's newer statement template (file suffix `_en_`): month first, comma after the day.
    Without it the whole statement parsed 0 rows while its printed totals were read
    fine - a **MISMATCH** line rather than a silent 0, but still a lost quarter.
    """
    m = re.match(r"(\d{1,2})\.?\s+([A-Za-zÄÖÜäöü]{3})[a-zäöü]*\s+(\d{4})", d)
    if not m:
        m_us = re.match(r"([A-Z][a-z]{2})[a-z]*\s+(\d{1,2}),\s+(\d{4})", d)
        if not m_us:
            return None
        idx = MONTHS.get(m_us.group(1).title())
        return f"{int(m_us.group(3)):04d}-{idx:02d}-{int(m_us.group(2)):02d}" if idx else None
    day, mon, yr = int(m.group(1)), m.group(2)[:3].title(), int(m.group(3))
    idx = MONTHS.get(mon) or MONTHS_DE.get(mon)
    if not idx:
        return None
    return f"{yr:04d}-{idx:02d}-{day:02d}"


def cents(x) -> int:
    """Whole cents. Money is compared in integers, never as floats with a tolerance."""
    return int(round(float(x) * 100))


class Rows(list):
    """The parsed rows. `chain_break` is the first place where a running balance does not
    follow from the rows, or None: {"date", "printed", "expected"}."""

    chain_break = None
    # True / False once a running balance was checked, None when there was none to check.
    chain_ok = None


def chain_step(newer: dict, older: dict):
    """Rows come newest-first: the balance after the newer row minus its amount must equal the
    older row's balance, to the cent. Returns None when it does, else the break."""
    expected = cents(older["_bal"]) + cents(newer["Amount"])
    if cents(newer["_bal"]) == expected:
        return None
    return {"date": newer["Date"], "printed": cents(newer["_bal"]) / 100, "expected": expected / 100}


def num(s):
    """'0,471.83' -> 0471.83 ; '0.471,83' -> 0471.83 ; '36 777.77' -> 36777.77."""
    s = s.strip().replace(" ", "").replace(" ", "")  # strip space thousands-seps
    if "," in s and "." in s:
        s = s.replace(".", "").replace(",", ".") if s.rfind(",") > s.rfind(".") else s.replace(",", "")
    elif "," in s:
        parts = s.split(",")
        s = s.replace(",", ".") if len(parts) == 2 and len(parts[1]) <= 2 else s.replace(",", "")
    try:
        return round(float(s), 2)
    except ValueError:
        return None


# ───────────────────────── Revolut ─────────────────────────
# The business template: every account prints its own summary, one figure per line
# ("Opening balance €10.00 / Money in €5.00 / Money out - €3.00 / Closing balance €12.00"),
# and one file can hold several accounts in several currencies.
_REV_SYMBOL = {"€": "EUR", "£": "GBP", "$": "USD"}
_REV_SUMMARY = re.compile(
    r"Balance summary\s+Opening balance\s*(?P<opening>\S[^\n]*?)\s*\n\s*Money in\s*(?P<in>\S[^\n]*?)\s*\n"
    r"\s*Money out\s*(?P<out>\S[^\n]*?)\s*\n\s*Closing balance\s*(?P<closing>\S[^\n]*?)\s*(?:\n|$)")


def _plain_lines(text):
    """The text without table bars and separator rows, one space between words."""
    out = []
    for line in text.split("\n"):
        line = re.sub(r"\s+", " ", line.replace("|", " ")).strip()
        if line and not re.fullmatch(r"[-\s]+", line):
            out.append(line)
    return "\n".join(out)


def _revolut_business(text):
    """Rows and totals of a business statement, or None when it is not that template.

    Each account is read and compared on its own. The returned totals are the sum over all
    accounts; an account whose own rows do not match is refused here, because two errors in two
    accounts could cancel out in the sum."""
    flat = _plain_lines(text)
    heads = list(_REV_SUMMARY.finditer(flat))
    if not heads:
        return None
    rows = []
    out_total = in_total = 0
    for i, h in enumerate(heads):
        money = {}
        ccy = None
        for part in ("opening", "in", "out", "closing"):
            m = re.fullmatch(r"([-+]?)\s*([€£$])\s?(\d[\d.,\s]*[.,]\d{2})", h.group(part))
            if not m or (ccy and _REV_SYMBOL[m.group(2)] != ccy):
                raise ValueError("Revolut: cannot read the balance summary of one of the accounts")
            ccy = _REV_SYMBOL[m.group(2)]
            money[part] = cents(num(m.group(3))) * (-1 if m.group(1) == "-" and part in ("opening", "closing") else 1)
        if money["opening"] + money["in"] - money["out"] != money["closing"]:
            raise ValueError(f"Revolut: the balance summary of the {ccy} account does not add up")
        body = flat[h.end(): heads[i + 1].start() if i + 1 < len(heads) else len(flat)]
        sym = next(k for k, v in _REV_SYMBOL.items() if v == ccy)
        part_rows, both = _revolut_rows(body, ccy, re.escape(sym) + r"\s?([\d][\d.,\s]*[.,]\d{2})")
        out_c = sum(cents(-r["Amount"]) for r in part_rows if r["Amount"] < 0)
        in_c = sum(cents(r["Amount"]) for r in part_rows if r["Amount"] > 0)
        if len(heads) > 1 and (out_c, in_c) != (money["out"] - both, money["in"] - both):
            raise ValueError(f"Revolut: the rows of the {ccy} account do not match its printed totals")
        rows += part_rows
        out_total += money["out"] - both
        in_total += money["in"] - both
    return rows, (out_total / 100, in_total / 100)


def parse_revolut(text):
    business = _revolut_business(text)
    if business:
        return business
    cm = re.search(r"\b(EUR|GBP|USD|BGN)\s+Statement", text)
    ccy = cm.group(1) if cm else "EUR"
    sym = {"EUR": "€", "GBP": "£", "USD": "$", "BGN": "лв"}.get(ccy, "€")
    # allow space/NBSP thousands separators (Revolut prints "an amount")
    amt_re = re.escape(sym) + r"\s?([\d][\d.,\s]*[.,]\d{2})"
    if ccy == "BGN":
        # BGN pockets print the code AFTER the amount ("0,946.00 BGN"), never "лв" -
        # the prefix pattern parsed a whole BGN statement as 0 rows. No space separator allowed here: "2023 0,943.32 BGN" must not
        # swallow the year.
        amt_re = r"(\d[\d,]*\.\d{2})\s?BGN\b"
    # Statement totals for validation. A multi-period statement (the Jun-Aug `_en_`
    # export) repeats "Balance summary ... Total" once PER SECTION, so the totals are
    # the SUM of every Total row - reading only the first reported 780/780 for a
    # statement whose rows summed to 927/1030 and flagged a false MISMATCH. Each
    # section also prints an "Account (E-Money)" row with the same figures; that row
    # is only the fallback for a statement with no Total row at all.
    tot = None
    out_sum = in_sum = 0.0
    hits = 0
    fallback = None
    for line in text.split("\n"):
        if not re.search(r"\b(Total|Account \(E-Money\))\b", line):
            continue
        a = re.findall(amt_re, line)
        if len(a) < 4:
            continue
        if re.search(r"\bTotal\b", line):
            out_sum += num(a[-3]) or 0.0
            in_sum += num(a[-2]) or 0.0
            hits += 1
        elif fallback is None:
            fallback = (num(a[-3]), num(a[-2]))
    if hits:
        tot = (round(out_sum, 2), round(in_sum, 2))
    elif fallback:
        tot = fallback

    rows, both = _revolut_rows(text, ccy, amt_re)
    if tot and both:
        tot = (round(tot[0] - both / 100, 2), round(tot[1] - both / 100, 2))
    return rows, tot


def _revolut_rows(text, ccy, amt_re):
    """The transaction rows of one account, plus the cents that the printed totals count twice.

    The fee of an incoming exchange stands in both totals: the full amount as money in and the fee
    as money out. The row itself, the running balance and the CSV export show the net amount, so
    the row stays net and the fee is returned to be taken off both totals. It is only taken when
    the fee line itself adds up to the cent ("Fee: 1.00 BGN 101.00 BGN" under a row of 100.00)."""
    # "12 Feb 2026" (older template) or "Jun 6, 2026" (the English template).
    # September is printed "Sept" (4 letters) - a 3-letter-only pattern parsed a whole
    # September statement as 0 rows.
    date_re = r"(\d{1,2}\s+[A-Z][a-z]{2,3}\s+\d{4}|[A-Z][a-z]{2,3}\s+\d{1,2},\s+\d{4})"
    both = 0
    rows = []
    for raw in text.split("\n"):
        line = raw.replace("|", " ")
        dm = re.search(r"^\s*" + date_re, line)
        if not dm:
            if rows and rows[-1]["Amount"] > 0 and re.match(r"\s*Fee:", line):
                fee = [cents(num(a)) for a in re.findall(amt_re, line)]
                if len(fee) == 2 and fee[1] == cents(rows[-1]["Amount"]) + fee[0]:
                    both += fee[0]
            continue
        amts = re.findall(amt_re, line)
        if len(amts) < 2:           # need at least txn amount + balance
            continue
        date = to_iso(dm.group(1))
        if not date:
            continue
        amount = num(amts[-2])      # 2nd-to-last = txn amount, last = balance
        if amount is None or amount == 0:
            continue
        # description = text between the date and the first amount
        after = line[dm.end():]
        desc = re.split(amt_re, after)[0]
        desc = re.sub(r"\s+", " ", desc).strip(" -")[:120] or "(unknown)"
        d = desc.lower()
        is_in = (
            d.startswith("payment from") or d.startswith("transfer from")
            or d.startswith("refund") or "cashback" in d or "reward" in d
            # a bounced outgoing transfer comes back as "Transfer to <name> refund"
            # (read as money out, the statement's in-total comes up short)
            or d.endswith(" refund")
            or "money added" in d or "top-up" in d or "top up" in d
            or d.startswith("received")  # "Received from Interactive Brokers/Trading212"
            or (d.startswith("exchanged to") and ccy.lower() in d)
        )
        rows.append({
            "Date": date,
            "Merchant": desc,
            "Amount": amount if is_in else -amount,
            "Currency": ccy,
        })
    return rows, both


# ───────────────────────── Amex (DE) ─────────────────────────
# Amex DE transaction rows come in TWO shapes. markitdown usually renders the
# statement page as a markdown table, but when a charge carries a wrapped detail
# block (flights print "Flugstrecke:/Von:/Nach:/Flugschein Nr:" under the row) the
# table detection collapses and that page emits PLAIN TEXT instead. Matching only
# the pipe form silently drops those charges. Both shapes must be accepted.
# Some older statements put an EMPTY column between the two dates
# ("| 72.75 |     | 75.75 | AMZN ..."): requiring adjacent date cells dropped every
# such row.
_AMEX_DE_PIPE = re.compile(r"^\|\s*(\d{2})\.(\d{2})\s*\|(?:\s*\|)*\s*(\d{2})\.(\d{2})\s*\|\s*(.*)$")
_AMEX_DE_PLAIN = re.compile(r"^\s*(\d{2})\.(\d{2})\s+(\d{2})\.(\d{2})\s+(\S.*)$")


def _amex_de_row(line):
    """Match an Amex DE transaction row in either the table or plain-text shape."""
    return _AMEX_DE_PIPE.match(line) or _AMEX_DE_PLAIN.match(line)


def parse_amex_de(text):
    import datetime as _dt
    pm = re.search(r"vom\s+(\d{2})\.(\d{2})\.(\d{2})\s*bis\s*(\d{2})\.(\d{2})\.(\d{2})", text)
    if not pm:
        # Rows print DD.MM only; the year comes from this line. A hard-coded
        # fallback year would date a whole statement wrong while its totals still
        # reconciled (totals do not depend on dates) - the exact class of silent
        # error. Fail loudly instead.
        raise ValueError("Amex DE: billing period 'vom DD.MM.YY bis DD.MM.YY' not found - cannot year-stamp rows")
    start_y, end_y = 2000 + int(pm.group(3)), 2000 + int(pm.group(6))
    p_start = _dt.date(start_y, int(pm.group(2)), int(pm.group(1)))
    p_end = _dt.date(end_y, int(pm.group(5)), int(pm.group(4)))

    # totals: header "... Gutschriften Neue Belastungen Neuer Saldo ..."
    gut = bel = None
    lines = text.split("\n")
    for i, line in enumerate(lines):
        if "Gutschriften" in line and "Belastungen" in line:
            for j in range(i + 1, min(i + 4, len(lines))):
                a = re.findall(r"(\d[\d.]*,\d{2})", lines[j])
                if len(a) >= 4:
                    gut, bel = num(a[1]), num(a[2])  # last-balance, GUT, BEL, new-balance
                    break
            break
    if gut is None:
        # 2024 layout: last balance on a line of its own, then "| - | 9.465,90 + | 1.990,42 = |"
        fm = re.search(r"(\d[\d.]*,\d{2})\s*\+\s*\|\s*(\d[\d.]*,\d{2})\s*=", text)
        if fm:
            gut, bel = num(fm.group(1)), num(fm.group(2))

    rows = []
    for idx, line in enumerate(lines):
        m = _amex_de_row(line)
        if not m:
            continue
        dd, mm = int(m.group(1)), int(m.group(2))
        rest = m.group(5)
        amts = re.findall(r"(\d[\d.]*,\d{2})", rest)
        betrag = num(amts[-1]) if amts else None
        if betrag is None or betrag == 0:
            # Wrapped-amount row: the charge wrapped onto the next line as a
            # standalone amount, e.g. "EXAMPLE TAXI  TOWN" then "05,27".
            # Look ahead until the next transaction row; take the first standalone amount.
            for nl in lines[idx + 1 : idx + 4]:
                if _amex_de_row(nl):
                    break  # next transaction row — give up
                # optional foreign amount first: "031,76 6,52" (foreign, then EUR)
                sa = re.fullmatch(r"\s*(?:\d[\d.]*,\d{2}\s+)?(\d[\d.]*,\d{2})\s*", nl)
                if sa:
                    betrag = num(sa.group(1))
                    break
                # ...or a dateless table row under it: "|  |  |  | 0.267,77 | 93,57 |"
                # (foreign amount, then EUR).
                cont = re.fullmatch(r"\|(?:\s*\|){2,}((?:\s*[\d.,]*\s*\|)+)\s*", nl)
                if cont:
                    ca = re.findall(r"(\d[\d.]*,\d{2})", cont.group(1))
                    if ca:
                        betrag = num(ca[-1])
                        break
        if (betrag is None or betrag == 0) and idx > 0:
            # ...or wrapped ABOVE the row: "25,40" then "| 60.10 | 58.20 | AMZN ... |  |"
            # Only taken when the previous row did not already claim it.
            sa = re.fullmatch(r"\s*(\d[\d.]*,\d{2})\s*", lines[idx - 1])
            prev = next((_amex_de_row(lines[k]) for k in range(idx - 2, max(idx - 6, -1), -1)
                         if _amex_de_row(lines[k])), None)
            prev_has_amt = bool(prev and re.findall(r"(\d[\d.]*,\d{2})", prev.group(5)))
            if sa and (prev is None or prev_has_amt):
                betrag = num(sa.group(1))
        if betrag is None or betrag == 0:
            continue
        if "|" in rest:
            details = re.split(r"\|", rest)[0]
        else:
            # Plain-text row: the amount columns are just trailing tokens, so cut
            # them off or they end up inside the merchant name. EUR uses a comma
            # decimal ("373,21"); an optional Fremdwährung amount sits before it
            # with a dot decimal ("092.79"). Requiring the dot form keeps a
            # merchant that genuinely ends in digits intact.
            details = re.sub(r"\s+\d[\d.]*,\d{2}\s*$", "", rest)
            details = re.sub(r"\s+\d[\d,]*\.\d{2}\s*$", "", details)
        details = re.sub(r"\s+", " ", details).strip()[:120] or "(unknown)"
        # infer year from the statement period
        yr = start_y
        try:
            if not (p_start <= _dt.date(start_y, mm, dd) <= p_end):
                yr = end_y
        except ValueError:
            pass
        date = f"{yr:04d}-{mm:02d}-{dd:02d}"
        # GUTSCHRIFT (credit/refund) may be on this line OR the next 1-2 lines.
        up = (details + " " + rest).upper()
        is_credit = "GUTSCHRIFT" in up or "ZAHLUNG ERHALTEN" in up
        # 3 lines, not 2: a table row is followed by its "| --- |" separator and a
        # foreign-currency line before the marker.
        for nl in lines[idx + 1 : idx + 4]:
            if _amex_de_row(nl) or nl.startswith("Saldo des laufenden Monats"):
                break  # next row / the month-total line owns any marker below it
            if "GUTSCHRIFT" in nl.upper():
                is_credit = True
                break
        rows.append({
            "Date": date,
            "Merchant": details,
            "Amount": betrag if is_credit else -betrag,
            "Currency": "EUR",
        })
    tot = (bel, gut) if (bel is not None and gut is not None) else None
    return rows, tot


# ───────────────────────── Amex (UK) ─────────────────────────
MON3 = {m: i for i, m in enumerate(
    ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"], 1)}


_UK_AMOUNT = r"(\d[\d,]*\.\d{2}|\.\d{2})"
# "Jan 12 Jan 13 SHOP 9.99", also printed without the spaces: "Jan12 Jan13 SHOP", "Jan 12Jan 13SHOP".
_UK_ROW = re.compile(r"^([A-Z][a-z]{2})\s?(\d{1,2})\s*([A-Z][a-z]{2})\s?(\d{1,2})(.*)$")
# Lines that end a transaction: a CR marker below one of them belongs to a total, not to the row.
_UK_STOP = re.compile(r"^(Total |OTHER ACCOUNT TRANSACTIONS|ITEMS IN SUSPENSE|Statement of Account|Page\s*\d|Prepared for)", re.I)


def parse_amex_uk(text):
    flat = _plain_lines(text)
    # period: "Statement Period From 20December to19January2026"
    pm = re.search(r"From\s*(\d{1,2})\s*([A-Za-z]+)\s*to\s*(\d{1,2})\s*([A-Za-z]+)\s*(\d{4})", flat)
    if not pm or pm.group(4)[:3].title() not in MON3:
        raise ValueError("Amex UK: 'Statement Period From ... to ... YYYY' not found - cannot year-stamp rows")
    end = (MON3[pm.group(4)[:3].title()], int(pm.group(3)))
    end_y = int(pm.group(5))

    # totals: "£302.55 - £302.55 + £7.77 = £7.77" → previous, credits, debits, closing
    tot = None
    a = r"£\s*(-?[\d,]+\.\d{2})"
    tm = re.search(a + r"\s*-\s*" + a + r"\s*\+\s*" + a + r"\s*=\s*" + a, flat)
    if tm:
        prev, credits, debits, closing = (cents(num(x)) for x in tm.groups())
        if prev - credits + debits == closing:
            tot = (debits / 100, credits / 100)

    rows = []
    cur = None      # the transaction whose further lines are being read
    suspense = False   # inside "Items in suspense": disputed charges, listed again outside the totals

    def close():
        if cur and cur["amount"]:
            name = re.sub(r"\s+", " ", cur["name"]).strip(" -")[:120] or "(unknown)"
            # Rows print day and month only. A transaction is never later than the end of the
            # statement, so a day after it belongs to the year before.
            year = end_y if (cur["month"], cur["day"]) <= end else end_y - 1
            rows.append({
                "Date": f"{year:04d}-{cur['month']:02d}-{cur['day']:02d}",
                "Merchant": name,
                "Amount": cur["amount"] if cur["credit"] else -cur["amount"],
                "Currency": "GBP",
            })

    for line in flat.split("\n"):
        m = _UK_ROW.match(line)
        if m and m.group(1) in MON3 and m.group(3) in MON3:
            close()
            cur = None
            if suspense:
                continue
            rest = m.group(5).strip()
            am = re.search(_UK_AMOUNT + r"\s*(CR)?$", rest)
            name = rest[:am.start()] if am else rest
            # an amount in the foreign currency may stand before the one in pounds
            name = re.sub(r"\s+\d[\d.,]*[.,]\d{2}\s*$", "", name)
            cur = {"month": MON3[m.group(1)], "day": int(m.group(2)), "name": name,
                   "amount": num(am.group(1)) if am else None,
                   "credit": bool(am and am.group(2)) or "PAYMENT RECEIVED" in rest.upper()}
            continue
        if _UK_STOP.match(line):
            close()
            cur = None
            if re.match(r"ITEMS IN SUSPENSE", line, re.I):
                suspense = True
            elif re.match(r"(Total new spend|OTHER ACCOUNT)", line, re.I):
                suspense = False
            continue
        if not cur:
            continue
        if re.search(r"(^|\s)CR$", line):
            cur["credit"] = True
            line = line[:-2].strip()
        if cur["amount"] is None:
            # the row wrapped: its amount stands alone on one of the next lines
            am = re.fullmatch(r"(?:.*\s)?" + _UK_AMOUNT, line)
            if am:
                cur["amount"] = num(am.group(1))
                continue
        if not cur["name"].strip() and re.search(r"[A-Za-z]", line):
            cur["name"] = line
            if "PAYMENT RECEIVED" in line.upper():
                cur["credit"] = True
    close()
    return rows, tot


# ───────────────────────── Wise (tolerant) ─────────────────────────
def parse_wise(text):
    lines = text.split("\n")
    cm = re.search(r"\b(EUR|GBP|USD|PHP|BGN)[\s-]+(?:statement|Auszug)", text, re.I)
    ccy = cm.group(1).upper() if cm else "EUR"
    # German downloads say "EUR-Auszug" / "14. Juli 2031" / "-6.777,77" instead of
    # "EUR statement" / "14 July 2031" / "-6,777.77". Detect and switch patterns —
    # the English-only patterns silently yielded 0 rows on a German statement.
    is_de = bool(re.search(r"EUR-Auszug|Kontoinhaber|Beschreibung", text))
    if is_de:
        DATE = re.compile(r"(\d{1,2}\.\s*(?:Januar|Februar|M[äa]rz|April|Mai|Juni|Juli|"
                          r"August|September|Oktober|November|Dezember)\s+20\d{2})")
        AMT = re.compile(r"(-?\d[\d.]*,\d{2})(?!\d)")
    else:
        DATE = re.compile(r"(\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+20\d{2})")
        AMT = re.compile(r"(-?[\d,]+\.\d{2})")
    rows = Rows()
    # Every line that prints an amount and a running balance, newest first, whether or not it
    # becomes a row below. A line that is skipped later (no date found, a zero amount) stays in
    # this list, so the balance check notices that money is missing from the rows.
    links = []
    # Amount and running balance are the LAST two things on a movement line. A description that
    # merely holds two amounts ("Converted 31.20 EUR to 1,150.00 THB (fee: 0.21 EUR)") is not a
    # movement: taking the last two amounts of any line made a second, false row out of it.
    END = re.compile(AMT.pattern + r"\s+" + AMT.pattern + r"\s*$")
    for idx, line in enumerate(lines):
        L = line.replace("|", " ")
        tail = END.search(L)
        if not tail:
            continue
        amts = [tail.group(1), tail.group(2)]
        amount = num(amts[-2])   # txn amount (signed), last = running balance
        link = {"Date": None, "Amount": amount or 0, "_bal": num(amts[-1]), "_row": False}
        links.append(link)
        if amount is None or amount == 0:
            continue
        dt = None
        # A Wise transaction prints its DESCRIPTION + amounts first and its date
        # on the NEXT line ("20 August 2026 | Transaction: TRANSFER-..."), and the
        # statement runs newest-first. Starting this search at idx-1 therefore
        # read the date line belonging to the transaction ABOVE - i.e. the
        # previous, LATER-dated charge. Checked against the dates printed in the
        # PDFs themselves, that mis-dated about half the rows, typically by
        # 1-5 days. Same charge, two dates: re-exports of an overlapping period
        # then failed to dedup (both phases key on the date) and imported twice.
        # The date is BELOW the amount, never above - so start at idx.
        for j in range(idx, min(len(lines), idx + 5)):
            dm = DATE.search(lines[j].replace("|", " "))
            if dm:
                dt = dm.group(1)
                break
        if not dt:
            continue
        before = re.sub(r"\s+", " ", AMT.split(L)[0]).strip()
        if len(before) < 4:
            for j in range(idx - 1, max(0, idx - 5), -1):
                cand = re.sub(r"\s+", " ", lines[j].replace("|", " ")).strip()
                low = cand.lower()
                if cand and any(c.isalpha() for c in cand) and not DATE.search(cand) \
                   and not low.startswith(("transaction", "reference", "card ending", "ref:", "incoming", "description")):
                    before = cand
                    break
        # "Kartentransaktion über an amount bei Atm 3671 Central Branch HOMETOWN"
        # (and its English twin) hold the real merchant AFTER the amount, so splitting
        # on the amount left every card payment named just "Kartentransaktion über".
        # Search the FULL line first: when the amount sits on the same line, splitting
        # on it truncates the text right before the "bei <merchant>" part, leaving the
        # useless stem "Kartentransaktion über".
        # A refund prints a NEGATIVE face value ("Card transaction of an amount issued by
        # Apple.com/bill ...", amount +005.39). Without the optional minus the regex missed
        # every refund and the merchant fell back to the bare stem "Card transaction of"
        # (seen on Apple refunds).
        CARD_RE = (r"(?:Kartentransaktion über|Card transaction of)\s+(-?[\d.,]+)\s*([A-Z]{3})\s+"
                   r"(?:bei|issued by)\s+(.+)$")
        full = re.sub(r"\s+", " ", line.replace("|", " ")).strip()
        cm2 = re.search(CARD_RE, full, re.I) or re.search(CARD_RE, before, re.I)
        is_cash = False
        if cm2:
            before = cm2.group(3).strip()
            # A card row CHARGED more than the face value printed in its own description,
            # in the SAME currency, is a cash withdrawal — the gap is Wise's ATM fee. A
            # real purchase charges exactly the face value and an FX purchase differs in
            # CURRENCY, not by a fee, so neither trips this. Without it the withdrawal
            # arrives named only after the ATM operator ("Str Sampletown", "City
            # Bank ATM 12"), which reads like a shop: on one statement
            # one landed uncategorised and one was auto-tagged Transfers — EXCLUDED from
            # totals — hiding real cash. A purchase with no gap between the two
            # amounts is correctly left alone.
            face = num(cm2.group(1))
            if face and cm2.group(2).upper() == (ccy or "").upper():
                delta = abs(amount) - face
                # Bounded: a withdrawal fee is a few percent. A larger gap is something
                # else and must not be silently relabelled as cash.
                if 0 < delta <= face * 0.10:
                    is_cash = True
        # a same-line hit drags the amount + running balance along behind the name
        # [\d.,]* not [\d.]*: a running balance with a comma thousands separator
        # ("-377.77 33,762.82") otherwise survives the strip and ends up glued onto the merchant.
        before = re.sub(r"\s+-?[\d.,]*[.,]\d{2}(\s+-?[\d.,]*[.,]\d{2})*\s*$", "", before).strip()
        desc = before[:120] or "(unknown)"
        if is_cash and "cash withdrawal" not in desc.lower():
            # "cash withdrawal" is an existing keyword in src/lib/categorise.ts -> Cash / ATM.
            desc = ("Cash withdrawal at " + desc)[:120]
        iso = to_iso(dt)
        if not iso:
            continue
        link["Date"] = iso
        link["_row"] = True
        rows.append({"Date": iso, "Merchant": desc, "Amount": amount, "Currency": ccy})

    # The statement prints no totals, but it prints the balance after every line. Newest first:
    # the balance after a line minus its amount must equal the balance of the line below it, to
    # the cent. A line that printed money but did not become a row is a break as well.
    if len(links) >= 2 and all(k["_bal"] is not None for k in links):
        rows.chain_ok = True
        for newer, older in zip(links, links[1:]):
            step = chain_step(newer, older)
            if step:
                rows.chain_ok = False
                rows.chain_break = rows.chain_break or step
        for k in links:
            if k["Amount"] and not k["_row"]:
                rows.chain_ok = False
                # No date and no expected balance: the line never became a row. Its amount names it.
                rows.chain_break = rows.chain_break or {"date": k["Date"], "printed": k["_bal"], "expected": None, "amount": k["Amount"]}
    return rows, None


def parse_revolut_csv(path):
    """Revolut's native CSV export (business format, 'Date started (UTC)' header).

    Better source than the PDF→markdown statement: machine-written, and the
    Balance column lets the whole file be verified — replaying the rows
    oldest-first, each row must satisfy prev_balance + Total amount == Balance.
    Returns (rows, chain_ok) where chain_ok is True/False, or None when no
    balance data exists. Raises on an unknown header (e.g. the personal-app CSV
    format) so a wrong-format file fails LOUDLY instead of parsing as 0 rows.

    Dates: use "Date completed" — that is what the PDF statements and the
    hand-entered DB rows carry (started 34.75 / completed 67.75 → 67.75).
    Amount: "Total amount" (signed, net of the conversion fee).
    """
    import csv as _csv
    with open(path, encoding="utf-8-sig", newline="") as fh:
        rdr = _csv.DictReader(fh)
        fields = rdr.fieldnames or []
        if "Date started (UTC)" not in fields or "Total amount" not in fields:
            raise ValueError(f"unknown Revolut CSV header: {fields[:6]}")
        raw = list(rdr)

    completed = []
    for r in raw:
        if (r.get("State") or "").strip().upper() != "COMPLETED":
            continue
        date = (r.get("Date completed (UTC)") or r.get("Date started (UTC)") or "").strip()[:10]
        if not re.match(r"\d{4}-\d{2}-\d{2}$", date):
            continue
        amount = num(r.get("Total amount") or "")
        if amount is None:
            continue
        ccy = (r.get("Payment currency") or "EUR").strip().upper() or "EUR"
        desc = re.sub(r"\s+", " ", (r.get("Description") or "").strip())
        ref = re.sub(r"\s+", " ", (r.get("Reference") or "").strip())
        merch = f"{desc} • {ref}" if desc and ref else (desc or ref or "(unknown)")
        completed.append({
            "Date": date, "Merchant": merch[:140], "Amount": amount, "Currency": ccy,
            "_bal": num(r.get("Balance") or ""),
            "_pocket": f"{(r.get('Account') or '').strip()}|{ccy}",
        })
    if raw and not completed:
        # Rows exist but none was usable: the State or date column changed shape.
        # Loud, never a quiet "0 txns | (no balance data)".
        raise ValueError(f"{len(raw)} rows but none COMPLETED with a YYYY-MM-DD date - export format changed?")

    # Balance-chain check per pocket (Account+currency). Export order is
    # newest-first, so walking the list forward: bal[i] - amount[i] == bal[i+1].
    chain_ok = None
    chain_break = None
    by_pocket = {}
    for row in completed:
        by_pocket.setdefault(row["_pocket"], []).append(row)
    for seq in by_pocket.values():
        if any(r["_bal"] is None for r in seq):
            continue
        for newer, older in zip(seq, seq[1:]):
            if chain_ok is None:
                chain_ok = True
            step = chain_step(newer, older)
            if step:
                chain_ok = False
                chain_break = chain_break or step

    rows = Rows()
    rows.chain_break = chain_break
    for r in completed:
        if r["Amount"] == 0:
            continue  # zero-value rows exist only for the balance chain
        rows.append({"Date": r["Date"], "Merchant": r["Merchant"],
                     "Amount": r["Amount"], "Currency": r["Currency"]})
    return rows, chain_ok


def parse_wise_csv(path):
    """Wise's native CSV export (one file per currency pocket, newest-first).

    Header: "TransferWise ID", Date, "Date Time", Amount, Currency, Description,
    "Payment Reference", "Running Balance", ..., Merchant, ..., "Total fees", ...,
    "Transaction Type", "Transaction Details Type".  A pocket with no activity
    exports as a header-only file — that is a legitimate 0, reported as such.

    Returns (rows, chain_ok) like parse_revolut_csv. Raises on an unknown header
    so a wrong-format file fails LOUDLY instead of parsing as 0 rows.

    Why this exists: the PDF path had to INFER the date's position
    on the page and got many rows wrong. The CSV prints
    the date in a column and a Running Balance that lets every row be replayed —
    the same machine-written guarantee the Revolut CSV gives.

    Shape rules, each one measured against the PDF and the CSV of the
    same account so the two sources dedup against each other:
      * FEE IS INSIDE Amount. A transfer with "Total fees 2.34" exports as ONE row
        Amount -0777.77 and the balance moves by exactly 0777.77 (chain verified
        28/28). The PDF prints TWO lines: principal "-449.80 ... (fee: 2.34 EUR)"
        and "-2.34 Wise Charges for: TRANSFER-<id>". Split the same way, or the
        principal never matches its PDF twin and imports twice.
      * CARD rows keep the fee folded in (the PDF folds it too) and carry the
        clean `Merchant` column; a card row charged more than the face value in
        its own Description, same currency, by <=10 %, is a cash withdrawal —
        identical heuristic to parse_wise so the label matches.
      * Date is the CSV `Date` column (DD-MM-YYYY).
    """
    import csv as _csv
    with open(path, encoding="utf-8-sig", newline="") as fh:
        rdr = _csv.DictReader(fh)
        fields = rdr.fieldnames or []
        need = ("TransferWise ID", "Date", "Amount", "Currency", "Description", "Running Balance")
        if any(f not in fields for f in need):
            raise ValueError(f"unknown Wise CSV header: {fields[:6]}")
        raw = list(rdr)
    if not raw:
        return [], None

    CARD_RE = re.compile(r"Card transaction of\s+(-?[\d.,]+)\s*([A-Z]{3})\s+issued by\s+(.+)$", re.I)
    kept = []
    for r in raw:
        d = (r.get("Date") or "").strip()
        m = re.match(r"(\d{2})-(\d{2})-(\d{4})$", d)
        if not m:
            continue
        date = f"{m.group(3)}-{m.group(2)}-{m.group(1)}"
        amount = num(r.get("Amount") or "")
        if amount is None:
            continue
        ccy = (r.get("Currency") or "EUR").strip().upper() or "EUR"
        desc = re.sub(r"\s+", " ", (r.get("Description") or "").strip())
        fee = num(r.get("Total fees") or "") or 0.0
        dtype = (r.get("Transaction Details Type") or "").strip().upper()
        merch = desc or "(unknown)"

        if dtype == "CARD":
            col = re.sub(r"\s+", " ", (r.get("Merchant") or "").strip())
            cm = CARD_RE.search(desc)
            merch = col or (cm.group(3).strip() if cm else desc)
            if cm:
                face = num(cm.group(1))
                if face and cm.group(2).upper() == ccy:
                    delta = abs(amount) - face
                    if 0 < delta <= face * 0.10 and "cash withdrawal" not in merch.lower():
                        merch = "Cash withdrawal at " + merch
            fee = 0.0                              # folded in, like the PDF

        kept.append({"Date": date, "Merchant": merch[:120], "Amount": amount,
                     "Currency": ccy, "_bal": num(r.get("Running Balance") or ""),
                     "_fee": fee, "_id": (r.get("TransferWise ID") or "").strip()})

    if not kept:
        # `raw` is non-empty here (a header-only pocket returned above), so every
        # row failed the DD-MM-YYYY / Amount parse. Reporting that as "(empty
        # pocket)" would hand a file full of rows the label that means
        # "legitimately empty".
        raise ValueError(f"{len(raw)} rows but none matched Date DD-MM-YYYY + Amount - export format changed?")

    # Balance chain, newest-first: bal[i] - Amount[i] == bal[i+1]. The ORIGINAL
    # amount (fee included) is what moved the balance.
    chain_ok = None
    chain_break = None
    if all(r["_bal"] is not None for r in kept):
        for newer, older in zip(kept, kept[1:]):
            if chain_ok is None:
                chain_ok = True
            step = chain_step(newer, older)
            if step:
                chain_ok = False
                chain_break = chain_break or step

    rows = Rows()
    rows.chain_break = chain_break
    for r in kept:
        amt, fee = r["Amount"], r["_fee"]
        if fee > 0 and amt < 0:
            principal = round(amt + fee, 2)              # -500.00 + 2.50 = -497.50
            if principal != 0:
                rows.append({"Date": r["Date"], "Currency": r["Currency"], "Amount": principal,
                             "Merchant": f"{r['Merchant']} (fee: {fee:.2f} {r['Currency']})"[:120]})
            rows.append({"Date": r["Date"], "Currency": r["Currency"], "Amount": -round(fee, 2),
                         "Merchant": f"Wise Charges for: {r['_id']}"[:120]})
            continue
        if amt == 0:
            continue
        rows.append({"Date": r["Date"], "Merchant": r["Merchant"],
                     "Amount": amt, "Currency": r["Currency"]})
    return rows, chain_ok


# ── Positioned-text PDFs: reconstruct visual lines from where the words stand on the page.
#    Used to find the bank name when the flat text lost it, and as the second reading of an
#    Amex UK statement. ──
def _page_lines(page):
    """The words of a page as visual lines, top to bottom, each line left to right. Words belong
    to one line when their tops lie within 1.5 points; the next line starts 3 points further."""
    lines = []
    for w in sorted(page.extract_words(), key=lambda w: (w["top"], w["x0"])):
        if lines and w["top"] - lines[-1][0]["top"] <= 1.5:
            lines[-1].append(w)
        else:
            lines.append([w])
    return [sorted(line, key=lambda w: w["x0"]) for line in lines]


def reconstruct_pdf_lines(path):
    import pdfplumber
    with pdfplumber.open(path) as pdf:
        return [" ".join(w["text"] for w in line) for p in pdf.pages for line in _page_lines(p)]


def amex_uk_lines(path):
    """The lines of an Amex UK statement with the "Foreign Spend" column left out.

    The flat text puts the amount in pounds and the foreign amount in any order, on one line or on
    two. On the page they cannot be confused: every amount in pounds ends at the same right edge."""
    import pdfplumber
    amount = re.compile(r"(\d[\d,]*)?\.\d{2}")
    out = []
    with pdfplumber.open(path) as pdf:
        for p in pdf.pages:
            lines = _page_lines(p)
            edges = [w["x1"] for line in lines if _UK_ROW.match(" ".join(w["text"] for w in line))
                     for w in line if amount.fullmatch(w["text"])]
            edge = max(edges) if edges else None
            for line in lines:
                if edge is not None and not any("£" in w["text"] for w in line):
                    line = [w for w in line if not (amount.fullmatch(w["text"]) and abs(w["x1"] - edge) > 2.5)]
                if line:
                    out.append(" ".join(w["text"] for w in line))
    return out
