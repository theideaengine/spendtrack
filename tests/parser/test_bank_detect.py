"""Bank detection reads the ISSUER from the masthead — a bank named in the body
is a payee. Each case below is a misdetection that really happened."""
from bank_detect import MASTHEAD, detect_csv, detect_csv_text, detect_text

FILLER = "Kontoinhaber Test Person, Musterstrasse 1, 12345 Musterstadt. " * 8


def test_masthead_is_300():
    # 300 sits between the latest genuine issuer name (offset 114) and the earliest
    # payee trap (375). Changing it needs the measurement redone, not a guess.
    assert MASTHEAD == 300


def test_issuer_in_the_masthead_wins():
    assert detect_text("Wise Europe SA\nEUR statement\n" + FILLER) == "wise"


def test_a_payee_outside_the_masthead_does_not_claim_the_file():
    body = "American Express Europe S.A.\nvom 01.07.31 bis 31.07.31\n" + FILLER
    assert len(body) > MASTHEAD
    text = body + "\nSEPA Überweisung an Wise Europe SA, wise.com, TransferWise\n" * 9
    assert detect_text(text) == "amex_de"


def test_amex_payee_inside_wise_is_not_amex():
    body = "Wise Europe SA\nEUR statement\n" + FILLER
    text = body + "\nSent money to AMERICAN EXPRESS EUROPE S.A. vom 01.07.31 bis 31.07.31\n"
    assert detect_text(text) == "wise"


def test_revolut_gets_the_wide_window_but_runs_last():
    business = "Account statement\nExample Advisory Limited\n" + FILLER + "\nRevolut Bank UAB\n"
    assert detect_text(business) == "revolut_md"
    # …and a Revolut direct debit inside another bank's statement must not claim it
    assert detect_text("Wise Europe SA\nEUR statement\n" + FILLER + "\nLastschrift Revolut\n") == "wise"


def test_unknown_document_is_none_not_a_guess():
    assert detect_text("Invoice 123\nTotal 45.00 EUR\n") is None


def test_csv_headers():
    assert detect_csv("Date started (UTC),Date completed (UTC),State,Total amount,Balance") == "revolut_csv"
    assert detect_csv("Action,Time,Ticker,No. of shares,Total,Result") == "trading212_csv"
    assert detect_csv("TransferWise ID,Date,Amount,Running Balance") == "wise_csv"
    assert detect_csv("Date,Description,Amount") is None


def test_metadata_rows_before_the_header_are_skipped():
    text = "\n" + "\n".join(f'"META {i}","x"' for i in range(14)) + \
           "\nDate started (UTC),Date completed (UTC),State,Total amount,Balance\n2031-07-01,2031-07-01,COMPLETED,1.00,1.00\n"
    assert detect_csv_text(text) == "revolut_csv"
