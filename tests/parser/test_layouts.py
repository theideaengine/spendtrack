"""The layouts of real Amex UK and Revolut statements, rebuilt with invented data.

Every layout here was once read wrongly or refused: the totals line with spaces or table bars,
dates without a space, the CR marker on a line of its own, an amount in pounds above or below its
row, a foreign amount next to it, and several Revolut accounts in one file.
"""
import pytest

import parse_statements as P
import statement_service as S


def ok(rows, totals):
    return S.reconcile(rows, totals)["ok"]


def pairs(rows):
    return [(r["Date"], r["Amount"]) for r in rows]


# ───────────────────────────── Amex UK, text ─────────────────────────────
UK = """American Express
Previous Balance New Credits New Debits Closing Balance
£ 100.00 - £ 130.00 + £ 90.50 = £60.50
Statement Period From 20 December to 19 January 2032
Transaction Process
Date Date Transaction Details Foreign Spend Amount £
Jan 2 Jan 3 PAYMENT RECEIVED - THANK YOU 100.00
CR
Dec 28Dec 29SAMPLE SHOP TOWN 40.00
Jan 5 Jan 6 EXAMPLE CAFE 20.50
Jan 7 Jan 8 REFUND SHOP 30.00
CR
Total new spend transactions for A PERSON 30.50
CR
OTHER ACCOUNT TRANSACTIONS
Jan 19 Jan 19 INTEREST CHARGE 30.00
Total of other account transactions 30.00
"""


def test_uk_totals_with_spaces_credits_and_dates_without_a_space():
    rows, totals = P.parse_amex_uk(UK)
    assert totals == (90.5, 130.0)
    assert pairs(rows) == [("2032-01-02", 100.0), ("2031-12-28", -40.0), ("2032-01-05", -20.5),
                           ("2032-01-07", 30.0), ("2032-01-19", -30.0)]
    assert [r["Merchant"] for r in rows][1:3] == ["SAMPLE SHOP TOWN", "EXAMPLE CAFE"]
    assert ok(rows, totals)


def test_uk_credit_marker_below_a_total_belongs_to_the_total():
    # the CR under "Total new spend" must not turn the row above it into a credit
    text = UK.replace("Jan 7 Jan 8 REFUND SHOP 30.00\nCR\n", "Jan 7 Jan 8 REFUND SHOP 30.00\n")
    rows, totals = P.parse_amex_uk(text)
    assert ("2032-01-07", -30.0) in pairs(rows)
    assert not ok(rows, totals)


def test_uk_table_layout_with_bars_and_marker_in_a_cell():
    text = ("American Express\n| | £100.00 - | £150.00 + | £70.00 | = £20.00 | |\n| --- | --- | --- |\n"
            "| Statement Period | | From 10March to9April2032 | |\n"
            "| Mar12 Mar13 | PAYMENT RECEIVED - THANK YOU | | 100.00 |\n| --- | --- |\nCR\n"
            "| Mar15 Mar16 | SAMPLE STORE | 81,40 | 70.00 |\n"
            "| Mar20 Mar21 | EXAMPLE HOTEL | 58,10 | 50.00 |\n| | | UNITED STATES DOLLARS | | CR |\n")
    rows, totals = P.parse_amex_uk(text)
    assert pairs(rows) == [("2032-03-12", 100.0), ("2032-03-15", -70.0), ("2032-03-20", 50.0)]
    assert rows[1]["Merchant"] == "SAMPLE STORE"
    assert ok(rows, totals)


def test_uk_wrapped_row_takes_its_amount_and_name_from_the_next_lines():
    text = ("£0.00 - £25.00 + £12.34 = -£12.66\n".replace("= -£12.66", "= £12.66")
            .replace("£0.00 -", "£25.32 -") +
            "Statement Period From 10 March to 9 April 2032\n"
            "Mar 12 Mar 13 LONG NAME SHOP\n12.34\n"
            "Mar 14 Mar 14 25.00\nPAYMENT RECEIVED - THANK YOU\nCR\n")
    rows, totals = P.parse_amex_uk(text)
    assert [(r["Merchant"], r["Amount"]) for r in rows] == [
        ("LONG NAME SHOP", -12.34), ("PAYMENT RECEIVED - THANK YOU", 25.0)]
    assert ok(rows, totals)


def test_uk_items_in_suspense_are_outside_the_totals():
    text = ("£80.00 - £80.00 + £5.00 = £5.00\nStatement Period From 10 March to 9 April 2032\n"
            "OTHER ACCOUNT TRANSACTIONS\nFeb 1 Mar 12 CREDIT FOR DISPUTED CHARGE 80.00\nCR\n"
            "Apr 9 Apr 9 INTEREST CHARGE 5.00\nTotal of other account transactions 75.00\nCR\n"
            "ITEMS IN SUSPENSE\nFeb 1 Mar 12 SUSPENSION OF DISPUTED CHARGE 80.00\n")
    rows, totals = P.parse_amex_uk(text)
    assert pairs(rows) == [("2032-02-01", 80.0), ("2032-04-09", -5.0)]
    assert ok(rows, totals)


def test_uk_totals_line_that_does_not_add_up_is_not_used():
    rows, totals = P.parse_amex_uk(UK.replace("= £60.50", "= £61.50"))
    assert totals is None


# ───────────────────────────── Amex UK, on the page ─────────────────────────────
WIDTH = {**{c: 556 for c in "0123456789£"}, ".": 278, ",": 278, " ": 278}


def make_pdf(items):
    """A one-page PDF. items = (x, top, text); an x given as ("right", x) ends the text there."""
    ops = []
    for x, top, text in items:
        if isinstance(x, tuple):
            x = x[1] - sum(WIDTH[c] for c in text) * 9 / 1000
        body = text.encode("cp1252").replace(b"\\", b"\\\\").replace(b"(", b"\\(").replace(b")", b"\\)")
        ops.append(b"BT /F1 9 Tf %.2f %.2f Td (%s) Tj ET" % (x, 800 - top, body))
    stream = b"\n".join(ops)
    objects = [b"<< /Type /Catalog /Pages 2 0 R >>", b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
               b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R "
               b"/Resources << /Font << /F1 5 0 R >> >> >>",
               b"<< /Length %d >>\nstream\n" % len(stream) + stream + b"\nendstream",
               b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"]
    out = b"%PDF-1.4\n"
    offsets = []
    for n, obj in enumerate(objects, 1):
        offsets.append(len(out))
        out += b"%d 0 obj\n" % n + obj + b"\nendobj\n"
    start = len(out)
    out += b"xref\n0 6\n0000000000 65535 f \n" + b"".join(b"%010d 00000 n \n" % o for o in offsets)
    return out + b"trailer << /Size 6 /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF" % start


POUNDS = ("right", 533)
UK_PAGE = [
    (50, 40, "American Express"), (50, 60, "Statement of Account"),
    (50, 80, "£100.00 - £100.00 + £62.70 = £62.70"),
    (50, 100, "Statement Period From 10 March to 9 April 2032"),
    (50, 140, "Mar 12 Mar 13"), (120, 140, "PAYMENT RECEIVED - THANK YOU"), (POUNDS, 140.2, "100.00"),
    (500, 150, "CR"),
    # the foreign amount stands 3 points above the row, the amount in pounds on it
    (POUNDS, 200.2, "42.10"), (("right", 418), 197, "51.80"), (50, 200, "Mar 15 Mar 16"), (120, 200, "SAMPLE HOTEL"),
    (120, 212, "UNITED STATES DOLLARS"),
    # the foreign amount is on the row itself, in the other column
    (50, 230, "Mar 17 Mar 18"), (120, 230, "EXAMPLE TAXI"), (("right", 418), 230, "25.30"), (POUNDS, 230.2, "20.60"),
]


def test_uk_page_is_read_by_position(client):
    d = client.post("/parse", files={"file": ("uk.pdf", make_pdf(UK_PAGE), "application/pdf")}).json()
    assert d["format"] == "amex_uk"
    assert [(r["Date"], r["Merchant"], r["Amount"]) for r in d["rows"]] == [
        ("2032-03-12", "PAYMENT RECEIVED - THANK YOU", 100.0),
        ("2032-03-15", "SAMPLE HOTEL", -42.1), ("2032-03-17", "EXAMPLE TAXI", -20.6)]
    assert d["validation"]["ok"] is True


def test_uk_page_with_a_missing_row_is_refused(client):
    d = client.post("/parse", files={"file": ("uk.pdf", make_pdf(UK_PAGE[:-4]), "application/pdf")}).json()
    assert d["validation"]["checked"] is True and d["validation"]["ok"] is False


def test_uk_page_without_transactions_says_so(client):
    page = [(50, 40, "American Express"), (50, 80, "£0.00 - £0.00 + £0.00 = £0.00"),
            (50, 100, "Statement Period From 10 March to 9 April 2032")]
    r = client.post("/parse", files={"file": ("uk.pdf", make_pdf(page), "application/pdf")})
    assert r.status_code == 422 and "no transactions" in r.json()["error"]


# ───────────────────────────── Revolut ─────────────────────────────
def account(sym, opening, money_in, money_out, closing, rows=""):
    return (f"Account statement\nBalance summary\nOpening balance {sym}{opening}\n"
            f"| Money in  |     | {sym}{money_in}   |     |\n| --------- | --- | --- | --- |\n"
            f"| Money out |     | - {sym}{money_out} |     |\nClosing balance {sym}{closing}\n"
            f"Transactions from 1 August 2031 to 31 August 2031\n{rows}")


EUR_ROWS = ("| 20 Aug 2031 | CAR | Sample Shop | €40.00 |          | €1 060.00 |\n"
            "9 Aug 2031 MOA Money added from EXAMPLE USER  €1 000.00 €1 100.00\n• top up\n")


def test_revolut_business_summary():
    rows, totals = P.parse_revolut(account("€", "100.00", "1 000.00", "40.00", "1 060.00", EUR_ROWS))
    assert pairs(rows) == [("2031-08-20", -40.0), ("2031-08-09", 1000.0)]
    assert totals == (40.0, 1000.0) and ok(rows, totals)


def test_revolut_business_reads_every_account_in_its_own_currency():
    text = (account("€", "100.00", "1 000.00", "40.00", "1 060.00", EUR_ROWS)
            + account("£", "5.00", "0.00", "3.00", "2.00", "| 3 Aug 2031 | CAR | Pound Shop | £3.00 | | £2.00 |\n")
            + account("$", "0.00", "0.00", "0.00", "0.00", "There were no transactions during this period\n"))
    rows, totals = P.parse_revolut(text)
    assert [(r["Currency"], r["Amount"]) for r in rows] == [("EUR", -40.0), ("EUR", 1000.0), ("GBP", -3.0)]
    assert ok(rows, totals)


def test_revolut_business_account_with_a_missing_row_is_refused():
    text = (account("€", "100.00", "1 000.00", "40.00", "1 060.00", EUR_ROWS)
            + account("£", "5.00", "0.00", "3.00", "2.00", "There were no transactions during this period\n"))
    with pytest.raises(ValueError, match="GBP account do not match"):
        P.parse_revolut(text)


def test_revolut_business_summary_that_does_not_add_up_is_refused():
    with pytest.raises(ValueError, match="does not add up"):
        P.parse_revolut(account("€", "100.00", "1 000.00", "40.00", "1 070.00", EUR_ROWS))


FEE = ("BGN Statement\nBalance summary\n| Total |     | 0.00 BGN | 201.00 BGN | 201.00 BGN | 0.00 BGN |\n"
       "| 13 Dec 2031 | Exchanged to BGN |     |     | 200.00 BGN | 200.00 BGN |\n"
       "|             | Fee: 1.00 BGN    |     |     | 201.00 BGN |            |\n"
       "14 Dec 2031 Transfer to EXAMPLE USER 200.00 BGN 0.00 BGN\n")


def test_revolut_fee_of_an_incoming_exchange_stands_in_both_totals():
    # printed: in 201.00 and out 201.00 (200.00 + the fee); the row and the balance are net
    rows, totals = P.parse_revolut(FEE)
    assert pairs(rows) == [("2031-12-13", 200.0), ("2031-12-14", -200.0)]
    assert totals == (200.0, 200.0) and ok(rows, totals)


def test_revolut_fee_line_that_does_not_add_up_is_not_taken_off():
    rows, totals = P.parse_revolut(FEE.replace("| 201.00 BGN |            |", "| 202.00 BGN |            |"))
    assert totals == (201.0, 201.0) and not ok(rows, totals)
