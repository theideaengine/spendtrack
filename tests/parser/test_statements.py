"""Statement parsing + reconciliation, against synthetic fixtures with KNOWN totals.

The point of these is the second test in each pair: a reconciliation that cannot
fail is not a check, so the sabotaged file must be caught, every time.
"""

import parse_statements as P
from conftest import fixture_path


# ───────────────────────── number + date primitives ─────────────────────────
def test_num_reads_eu_and_uk_thousands():
    assert P.num("1.234,56") == 1234.56      # German style
    assert P.num("1,234.56") == 1234.56      # UK
    assert P.num("-2.400,00") == -2400.0     # a German amount: dot for thousands, comma for cents
    assert P.num("21 500.00") == 21500.0     # space thousands separator
    assert P.num("12,5") == 12.5
    assert P.num("n/a") is None


def test_to_iso_reads_english_german_and_us_forms():
    assert P.to_iso("12 Feb 2031") == "2031-02-12"
    assert P.to_iso("27. Juli 2031") == "2031-07-27"
    assert P.to_iso("3. März 2031") == "2031-03-03"
    assert P.to_iso("15. Dezember 2031") == "2031-12-15"
    assert P.to_iso("Jun 6, 2031") == "2031-06-06"   # Revolut's `_en_` template
    assert P.to_iso("not a date") is None


# ───────────────────────────── Revolut CSV ─────────────────────────────
def test_revolut_pdf_reads_four_letter_sept():
    # Revolut prints September as "Sept"; a 3-letter-only date pattern parsed the
    # whole September statement as 0 rows.
    text = (
        "| 9 Sept 2031 | CAR | Corner Cafe 12 | €23.40 |     | €14.20  |\n"
        "3 Sept 2031 FEE Account Fee • Plan fee €7.00 -€2.00\n"
        "6 Sept 2031 MOA Money added from EXAMPLE USER  €250.00 €266.40\n"
        "| 21 Aug 2031 | CAR | City Hall Online Serv | €2 350.00 |          | €615.00 |\n"
    )
    rows, _ = P.parse_revolut(text)
    got = [(r["Date"], r["Amount"]) for r in rows]
    assert got == [("2031-09-09", -23.4), ("2031-09-03", -7.0),
                   ("2031-09-06", 250.0), ("2031-08-21", -2350.0)]


def test_revolut_csv_rows_totals_and_clean_balance_chain():
    rows, chain_ok = P.parse_revolut_csv(fixture_path("revolut_ok.csv"))
    assert len(rows) == 10
    assert round(sum(-r["Amount"] for r in rows if r["Amount"] < 0), 2) == 364.92
    assert round(sum(r["Amount"] for r in rows if r["Amount"] > 0), 2) == 4803.11
    assert chain_ok is True


def test_revolut_csv_sabotaged_balance_is_caught():
    """Identical rows and totals to revolut_ok.csv — one running balance is off by
    EUR 10. Totals alone would pass it; only the balance chain can see it."""
    rows, chain_ok = P.parse_revolut_csv(fixture_path("revolut_broken.csv"))
    assert len(rows) == 10
    assert round(sum(-r["Amount"] for r in rows if r["Amount"] < 0), 2) == 364.92
    assert chain_ok is False


def test_revolut_csv_unknown_header_raises_instead_of_returning_nothing(tmp_path):
    p = tmp_path / "personal-app.csv"
    p.write_text("Type,Product,Started Date,Amount\nCARD,Current,2031-07-01,-5.00\n", encoding="utf-8")
    try:
        P.parse_revolut_csv(str(p))
    except ValueError as e:
        assert "header" in str(e).lower()
    else:
        raise AssertionError("an unknown Revolut header must raise, not parse 0 rows")


# ───────────────────────────── Wise PDF text ─────────────────────────────
WISE_DE = """Wise Europe SA
EUR-Auszug
Kontoinhaber Test Person
Beschreibung Eingehend Ausgehend Betrag
Geld überwiesen an Beispiel GmbH | -2.400,00 | 1.850,50
14. Juli 2031 | Transaktion: TRANSFER-1
Kartentransaktion über 5,99 EUR bei Spotify STOCKHOLM | -5,99 | 4.250,50
8. Juli 2031 | Transaktion: CARD-2
"""

WISE_EN = """Wise Europe SA
EUR statement
Description Incoming Outgoing Amount
Sent money to Example Ltd | -2,400.00 | 1,850.50
14 July 2031 | Transaction: TRANSFER-1
Card transaction of 280.00 EUR issued by Str Sampletown | -284.50 | 4,250.50
8 July 2031 | Transaction: CARD-2
"""


def test_wise_german_download_is_not_an_empty_month():
    rows, _ = P.parse_wise(WISE_DE)
    assert [(r["Date"], r["Amount"]) for r in rows] == [
        ("2031-07-14", -2400.0), ("2031-07-08", -5.99)]
    assert rows[1]["Merchant"].startswith("Spotify")


def test_wise_date_comes_from_the_line_below_and_atm_gap_means_cash():
    rows, _ = P.parse_wise(WISE_EN)
    assert [r["Date"] for r in rows] == ["2031-07-14", "2031-07-08"]
    # 280.00 face, 284.50 charged, same currency -> an ATM fee, so it is cash
    assert rows[1]["Merchant"].lower().startswith("cash withdrawal at")


def test_wise_pdf_balance_chain_is_checked():
    rows, totals = P.parse_wise(WISE_EN)
    assert totals is None and rows.chain_ok is True and rows.chain_break is None
    rows, _ = P.parse_wise(WISE_DE)
    assert rows.chain_ok is True


def test_wise_pdf_wrong_balance_breaks_the_chain():
    rows, _ = P.parse_wise(WISE_EN.replace("1,850.50", "1,860.50"))
    assert rows.chain_ok is False
    assert rows.chain_break["date"] == "2031-07-14"
    assert round(rows.chain_break["printed"] - rows.chain_break["expected"], 2) == 10.00


def test_wise_pdf_line_without_a_date_is_not_lost_silently():
    # a third movement whose date line is missing: it prints money but cannot become a row
    text = WISE_EN + "Sent money to Sample Shop | -40.00 | 4,534.50\n"
    rows, _ = P.parse_wise(text)
    assert len(rows) == 2
    assert rows.chain_ok is False


def test_wise_pdf_break_of_an_unread_line_carries_its_amount():
    text = "EUR statement\nCard fee 0 -10.00 90.00\nx\nx\nx\nx\nx\nShop -5.00 100.00\n3 July 2031 | Transaction: CARD-1\n"
    rows, _ = P.parse_wise(text)
    assert rows.chain_ok is False
    assert rows.chain_break == {"date": None, "printed": 90.0, "expected": None, "amount": -10.0}


def test_wise_pdf_exchange_description_is_not_a_second_row():
    # the description names two amounts; only the line below it is the movement
    text = ("Wise Europe SA\nEUR statement\n"
            "Converted 31.20 EUR to 1,150.00 THB (fee: 0.21 EUR)\n"
            "| | | | -31.41 | 44.09 |\n"
            "| 19 December 2031 | Transaction: BALANCE-1 | | | |\n"
            "Sent money to Example Ltd | -2,400.00 | 75.50\n"
            "14 December 2031 | Transaction: TRANSFER-1\n")
    rows, _ = P.parse_wise(text)
    assert [(r["Date"], r["Amount"]) for r in rows] == [("2031-12-19", -31.41), ("2031-12-14", -2400.0)]
    assert rows[0]["Merchant"].startswith("Converted")
    assert rows.chain_ok is True


def test_wise_pdf_single_line_has_nothing_to_check():
    one = "Wise Europe SA\nEUR statement\nSent money to Example Ltd | -2,400.00 | 1,850.50\n14 July 2031 | Transaction: TRANSFER-1\n"
    rows, _ = P.parse_wise(one)
    assert len(rows) == 1 and rows.chain_ok is None
