"""The HTTP layer: Trading 212 conventions, upload safety, /health, and the
end-to-end /parse verdicts."""
import io
import zipfile

import statement_service as S
from conftest import fixture_path

T212_HEADER = "Action,Time,Ticker,No. of shares,Price / share,Currency (Total),Total,Result\n"


def t212(*lines: str) -> str:
    return T212_HEADER + "\n".join(lines) + "\n"


# ───────────────────────── Trading 212 conventions ─────────────────────────
def test_trading212_fixture_conventions():
    with open(fixture_path("trading212.csv"), encoding="utf-8") as fh:
        rows = S.parse_trading212_csv(fh.read())
    by = {r["Merchant"].split(" (")[0]: r for r in rows}
    assert by["Deposit"]["Category"] == "transfers" and by["Deposit"]["Amount"] > 0
    assert by["Market buy ABC"]["Category"] == "transfers" and by["Market buy ABC"]["Amount"] < 0
    assert by["Market sell ABC"]["Category"] == "transfers" and by["Market sell ABC"]["Amount"] > 0
    assert by["Interest on cash"]["Category"] == "other-income"
    assert by["Card debit"]["Category"] == "fees" and by["Card debit"]["Amount"] < 0
    assert by["Withdrawal"]["Amount"] < 0
    # realised P/L rides on the label — /trading parses it back out
    assert any("(realised 113.40)" in r["Merchant"] for r in rows)


def test_stop_and_limit_orders_are_position_changes_not_dropped_rows():
    unknown: list[str] = []
    rows = S.parse_trading212_csv(t212(
        "Stop sell,2031-08-19 15:00:00,DEF,5,300.10,EUR,1500.50,-20.25",
        "Stop limit sell,2031-08-20 15:00:00,ABC,3,150.00,EUR,450.00,12.00",
        "Limit sell,2031-08-21 15:00:00,XYZ,2,200.00,EUR,400.00,5.00",
        "Limit buy,2031-08-22 15:00:00,XYZ,2,190.00,EUR,380.00,",
        "Stop buy,2031-08-23 15:00:00,ABC,1,155.00,EUR,155.00,",
    ), unknown)
    assert unknown == []
    assert [(r["Merchant"].split(" (")[0], r["Amount"], r["Category"]) for r in rows] == [
        ("Market sell DEF", 1500.50, "transfers"),
        ("Market sell ABC", 450.0, "transfers"),
        ("Market sell XYZ", 400.0, "transfers"),
        ("Market buy XYZ", -380.0, "transfers"),
        ("Market buy ABC", -155.0, "transfers"),
    ]
    assert "(realised -20.25)" in rows[0]["Merchant"]


def test_dividends_are_income():
    rows = S.parse_trading212_csv(t212(
        "Dividend (Ordinary),2031-08-15 10:00:00,DEF,5,1.10,EUR,5.50,",
        "Dividend (Dividend),2031-08-16 10:00:00,XYZ,2,0.50,EUR,1.00,",
    ))
    assert [(r["Merchant"], r["Amount"], r["Category"]) for r in rows] == [
        ("Dividend DEF", 5.5, "other-income"), ("Dividend XYZ", 1.0, "other-income")]


def test_time_utc_header_and_new_card_cost():
    # A newer export: the date column is `Time (UTC)`, and a `New card cost` fee appears.
    text = ("Action,Time (UTC),Ticker,Currency (Total),Total,Result\n"
            "Interest on cash,2031-09-05 02:41:07+00:00,,EUR,0.03,\n"
            "New card cost,2031-09-23 09:10:55+00:00,,EUR,-3.50,\n")
    unknown = []
    rows = S.parse_trading212_csv(text, unknown)
    assert [(r["Date"], r["Merchant"], r["Amount"], r["Category"]) for r in rows] == [
        ("2031-09-05", "Interest on cash", 0.03, "other-income"),
        ("2031-09-23", "New card cost", -3.5, "fees")]
    assert unknown == []


def test_unreadable_date_is_reported_not_skipped():
    unknown = []
    rows = S.parse_trading212_csv("Action,When,Currency (Total),Total\nDeposit,yesterday,EUR,100\n", unknown)
    assert rows == [] and len(unknown) == 1


def test_unknown_action_is_reported_never_silently_dropped():
    unknown: list[str] = []
    rows = S.parse_trading212_csv(t212(
        "Deposit,2031-08-01 10:00:00,,,,EUR,100.00,",
        "Stock split,2031-08-02 10:00:00,ABC,,,EUR,42.00,",
    ), unknown)
    assert len(rows) == 1
    assert len(unknown) == 1 and "Stock split" in unknown[0] and "42.0" in unknown[0]


def test_parse_endpoint_surfaces_unknown_actions_in_the_verdict(client):
    body = t212(
        "Deposit,2031-08-01 10:00:00,,,,EUR,100.00,",
        "Stock split,2031-08-02 10:00:00,ABC,,,EUR,42.00,",
    )
    r = client.post("/parse", files={"file": ("t212.csv", body, "text/csv")})
    assert r.status_code == 200
    d = r.json()
    assert d["format"] == "trading212_csv"
    assert len(d["rows"]) == 1
    assert "UNKNOWN ACTION" in d["validation"]["detail"]
    assert d["validation"]["unknownActions"] and "Stock split" in d["validation"]["unknownActions"][0]
    assert any("NOT imported" in w for w in d["warnings"])


# ───────────────────────────── /parse end to end ─────────────────────────────
def _post_fixture(client, name):
    with open(fixture_path(name), "rb") as fh:
        return client.post("/parse", files={"file": (name, fh.read(), "text/csv")})


def test_parse_revolut_ok(client):
    d = _post_fixture(client, "revolut_ok.csv").json()
    assert d["format"] == "revolut_csv" and len(d["rows"]) == 10
    assert d["validation"]["ok"] is True
    assert (d["validation"]["out"], d["validation"]["in"]) == (364.92, 4803.11)
    assert "balance-chain OK" in d["validation"]["detail"]


def test_parse_revolut_sabotage_is_caught(client):
    d = _post_fixture(client, "revolut_broken.csv").json()
    assert d["validation"]["ok"] is False
    assert "BALANCE-CHAIN MISMATCH" in d["validation"]["detail"]


def test_bom_prefixed_upload_still_detected(client):
    with open(fixture_path("revolut_ok.csv"), "rb") as fh:
        data = b"\xef\xbb\xbf" + fh.read()
    d = client.post("/parse", files={"file": ("bom.csv", data, "text/csv")}).json()
    assert d["format"] == "revolut_csv" and len(d["rows"]) == 10


def test_unrecognised_csv_falls_back_instead_of_guessing(client):
    r = client.post("/parse", files={"file": ("x.csv", "Date,Description,Amount\n2031-01-01,a,1\n", "text/csv")})
    assert r.json()["fallback"] == "generic-csv"


def test_empty_upload_is_400(client):
    assert client.post("/parse", files={"file": ("x.csv", b"", "text/csv")}).status_code == 400


# ───────────────────────────── upload safety ─────────────────────────────
def test_strip_bom_handles_a_pdf_with_a_bom():
    assert S.strip_bom(b"\xef\xbb\xbf%PDF-1.7") == b"%PDF-1.7"
    assert S.strip_bom(b"%PDF-1.7") == b"%PDF-1.7"


def _zip(name: str, payload: bytes) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr(name, payload)
    return buf.getvalue()


def test_unwrap_zip_returns_the_statement_inside():
    inner = S.unwrap_zip(_zip("statement.csv", b"a,b\n1,2\n"))
    assert inner == (b"a,b\n1,2\n", "statement.csv")


def test_zip_bomb_is_refused_before_it_is_inflated(monkeypatch):
    # Small cap so the test does not need a real 25 MB payload: what matters is that
    # the DECLARED uncompressed size is checked, because the upload cap only ever
    # sees the compressed bytes.
    monkeypatch.setattr(S, "MAX_BYTES", 1024)
    bomb = _zip("statement.csv", b"0" * 200_000)
    assert len(bomb) < 1024            # passes the upload-size check…
    assert S.unwrap_zip(bomb) is None  # …and is still refused


def test_zip_bomb_via_the_endpoint_is_422(client, monkeypatch):
    monkeypatch.setattr(S, "MAX_BYTES", 1024)
    r = client.post("/parse", files={"file": ("s.zip", _zip("statement.csv", b"0" * 200_000), "application/zip")})
    assert r.status_code == 422


# ───────────────────────────── /health + engine ─────────────────────────────
def test_health_stays_ok_when_ollama_is_down(client, monkeypatch):
    monkeypatch.setattr(S, "OLLAMA_URL", "http://127.0.0.1:9")   # discard port: refused
    d = client.get("/health").json()
    assert d == {"ok": True, "engine": S.RECEIPT_ENGINE, "ollamaUp": False}


def test_health_leaks_no_urls_models_or_key_state(client, monkeypatch):
    monkeypatch.setattr(S, "ollama_up", lambda: True)
    assert set(client.get("/health").json()) == {"ok", "engine", "ollamaUp"}


def test_receipt_engine_cannot_be_overridden_per_request(client, monkeypatch):
    """A form field used to pick the engine, so any local process could send a
    receipt to OpenRouter. Only the environment decides now."""
    called: list[str] = []

    async def fake_ollama(data):
        called.append("ollama")
        raise S.EngineError("stop here", 503, "test")

    async def fake_openrouter(data):
        called.append("openrouter")
        raise S.EngineError("stop here", 503, "test")

    monkeypatch.setattr(S, "RECEIPT_ENGINE", "ollama")
    monkeypatch.setattr(S, "read_via_ollama", fake_ollama)
    monkeypatch.setattr(S, "read_via_openrouter", fake_openrouter)
    png = b"\x89PNG\r\n\x1a\n" + b"0" * 64
    client.post("/receipt", files={"file": ("r.png", png, "image/png")}, data={"engine": "openrouter"})
    assert called == ["ollama"]


# ───────────────────────── split prefill: pass-2 lines ─────────────────────────
def test_clean_lines_parses_string_amounts_and_drops_unreadable_lines():
    out = S.clean_lines([
        {"label": "Milk 1L", "amount": "1,20", "currency": "eur"},
        {"label": "Bread", "amount": 2.3, "currency": "EUR"},
        {"label": "Rabatt", "amount": -0.5, "currency": None},
        {"label": "", "amount": 9.99},
        {"label": "No amount", "amount": None},
        {"label": "Garbage", "amount": "n/a"},
    ])
    assert [l["label"] for l in out] == ["Milk 1L", "Bread", "Rabatt"]
    assert [l["amount"] for l in out] == [1.2, 2.3, -0.5]
    assert out[0]["currency"] == "EUR" and out[2]["currency"] is None


def test_clean_lines_empty_input():
    assert S.clean_lines([]) == []
    assert S.clean_lines(None) == []


# ───────────── the gate: token, declared size and rate BEFORE the body ─────────────
CSV_UPLOAD = {"file": ("x.csv", b"a,b\n1,2\n", "text/csv")}


def test_wrong_token_is_401(client):
    r = client.post("/parse", files=CSV_UPLOAD, headers={"X-Parser-Token": "not-the-token"})
    assert r.status_code == 401 and r.json() == {"error": "bad parser token"}
    r = client.post("/receipt", files=CSV_UPLOAD, headers={"X-Parser-Token": "not-the-token"})
    assert r.status_code == 401


def test_missing_token_is_401(client):
    r = client.post("/parse", files=CSV_UPLOAD, headers={"X-Parser-Token": ""})
    assert r.status_code == 401


def test_unset_token_fails_closed_with_503(client, monkeypatch):
    monkeypatch.setattr(S, "PARSER_TOKEN", "")
    for path in ("/parse", "/receipt"):
        r = client.post(path, files=CSV_UPLOAD)
        assert r.status_code == 503 and "PARSER_TOKEN" in r.json()["error"]


def test_health_needs_no_token_and_everything_else_does(client):
    assert client.get("/health", headers={"X-Parser-Token": ""}).status_code == 200
    assert client.get("/nope", headers={"X-Parser-Token": ""}).status_code == 401


def test_token_is_checked_before_the_handler_and_before_the_size(client, monkeypatch):
    """A caller with no token must be turned away on the headers alone — the handler,
    and with it the multipart parsing, is never reached."""
    reached: list[str] = []
    monkeypatch.setattr(S, "detect_csv_text", lambda text: reached.append("handler") or None)
    monkeypatch.setattr(S, "MAX_BYTES", 1024)
    monkeypatch.setattr(S, "FORM_OVERHEAD", 0)
    big = {"file": ("x.csv", b"0" * 5000, "text/csv")}
    assert client.post("/parse", files=big, headers={"X-Parser-Token": "wrong"}).status_code == 401
    assert reached == []


def test_declared_size_over_the_cap_is_413_before_the_handler(client, monkeypatch):
    reached: list[str] = []
    monkeypatch.setattr(S, "detect_csv_text", lambda text: reached.append("handler") or None)
    monkeypatch.setattr(S, "MAX_BYTES", 1024)
    monkeypatch.setattr(S, "FORM_OVERHEAD", 0)
    r = client.post("/parse", files={"file": ("x.csv", b"0" * 5000, "text/csv")})
    assert r.status_code == 413 and reached == []


def test_uploads_are_capped_per_minute(client, monkeypatch):
    monkeypatch.setattr(S, "RATE_PER_MIN", 2)
    assert client.post("/parse", files=CSV_UPLOAD).status_code == 200
    assert client.post("/parse", files=CSV_UPLOAD).status_code == 200
    r = client.post("/parse", files=CSV_UPLOAD)
    assert r.status_code == 429 and int(r.headers["Retry-After"]) >= 1
    # a refused token does not use up the window, and /health is never counted
    assert client.get("/health").status_code == 200


def test_nosniff_on_every_answer(client):
    assert client.get("/health").headers["X-Content-Type-Options"] == "nosniff"
    denied = client.post("/parse", files=CSV_UPLOAD, headers={"X-Parser-Token": "wrong"})
    assert denied.headers["X-Content-Type-Options"] == "nosniff"
    assert client.post("/parse", files=CSV_UPLOAD).headers["X-Content-Type-Options"] == "nosniff"


# ───────────────────────── untrusted PDFs: page cap + time limit ─────────────────────────
PDF_UPLOAD = {"file": ("s.pdf", b"%PDF-1.4 not really a pdf", "application/pdf")}


def test_pdf_over_the_page_cap_is_refused(client, monkeypatch):
    monkeypatch.setattr(S, "pdf_page_count", lambda path: S.MAX_PDF_PAGES + 1)
    read: list[str] = []
    monkeypatch.setattr(S, "pdf_to_markdown", lambda path: read.append(path) or "")
    r = client.post("/parse", files=PDF_UPLOAD)
    assert r.status_code == 413 and "pages" in r.json()["error"]
    assert read == []   # refused before the expensive read


def test_pdf_that_takes_too_long_is_given_up_with_504(client, monkeypatch):
    import time

    def slow(data, name, warnings):
        time.sleep(0.4)
        return [], None, None

    monkeypatch.setattr(S, "_parse_pdf", slow)
    monkeypatch.setattr(S, "PARSE_TIMEOUT_S", 0.05)
    r = client.post("/parse", files=PDF_UPLOAD)
    assert r.status_code == 504 and "Nothing was imported" in r.json()["hint"]


def test_unreadable_pdf_is_still_a_422_and_leaves_no_temp_file(client, monkeypatch):
    seen: list[str] = []

    def boom(path):
        seen.append(path)
        raise RuntimeError("broken")

    monkeypatch.setattr(S, "pdf_to_markdown", boom)
    r = client.post("/parse", files=PDF_UPLOAD)
    assert r.status_code == 422 and "Could not read the PDF" in r.json()["error"]
    import os
    assert seen and not os.path.exists(seen[0])


# ───────────────────────── /receipt with a fake two-pass model ─────────────────────────
PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 64


def _fake_model(monkeypatch, pass_one: str, pass_two: str):
    calls: list[str] = []

    async def fake(data, prompt=S.RECEIPT_PROMPT, system=S.RECEIPT_SYSTEM):
        second = prompt == S.AMOUNT_LINES_PROMPT
        calls.append("two" if second else "one")
        if second:
            assert system is None   # never a system prompt on pass 2
        return (pass_two if second else pass_one), "fake-model"

    monkeypatch.setattr(S, "RECEIPT_ENGINE", "ollama")
    monkeypatch.setattr(S, "read_via_ollama", fake)
    return calls


def test_receipt_both_passes_agree(client, monkeypatch):
    _fake_model(
        monkeypatch,
        '{"vendor": "Corner Shop", "date": "12/07/2031", "amount": 42.5, "currency": "€", '
        '"type": "EXPENSE", "note": "groceries", "confidence": 1.0}',
        '{"lines": [{"label": "Subtotal", "amount": 35.0, "currency": "EUR"}, '
        '{"label": "VAT 19%", "amount": 7.5, "currency": "EUR"}, '
        '{"label": "TOTAL", "amount": 42.5, "currency": "EUR"}]}',
    )
    r = client.post("/receipt", files={"file": ("r.png", PNG, "image/png")})
    d = r.json()
    assert r.status_code == 200
    assert d["amount"] == 42.5 and d["agrees"] is True
    assert d["date"] == "2031-07-12" and d["currency"] == "EUR" and d["vendor"] == "Corner Shop"
    assert d["labelled"] == {"amount": 42.5, "label": "TOTAL", "rule": "total"}
    assert "passOneAmount" not in d and d["model"] == "fake-model" and d["engine"] == "ollama"
    assert [ln["label"] for ln in d["lines"]] == ["Subtotal", "VAT 19%", "TOTAL"]


def test_receipt_passes_disagree_and_the_labelled_read_wins(client, monkeypatch):
    _fake_model(
        monkeypatch,
        '{"vendor": "Lettings Ltd", "date": "2031-07-12", "amount": 950.0, "currency": "GBP", '
        '"type": "EXPENSE", "note": null, "confidence": 1.0}',
        '{"lines": [{"label": "Invoice total", "amount": 950.0, "currency": "GBP"}, '
        '{"label": "Security Deposit", "amount": 500.0, "currency": "GBP"}, '
        '{"label": "AMOUNT DUE NOW (deposit)", "amount": 237.5, "currency": "£"}]}',
    )
    d = client.post("/receipt", files={"file": ("r.png", PNG, "image/png")}).json()
    assert d["agrees"] is False
    assert d["amount"] == 237.5 and d["passOneAmount"] == 950.0
    assert d["labelled"]["rule"] == "due_now" and d["currency"] == "GBP"


def test_receipt_with_no_json_from_the_model_is_422(client, monkeypatch):
    _fake_model(monkeypatch, "I cannot read this image, sorry.", '{"lines": []}')
    r = client.post("/receipt", files={"file": ("r.png", PNG, "image/png")})
    assert r.status_code == 422 and "Could not read a transaction" in r.json()["error"]


def test_receipt_without_a_labelled_total_says_so_and_retries_pass_two_once(client, monkeypatch):
    calls = _fake_model(
        monkeypatch,
        '{"vendor": "Kiosk", "date": "2031-07-12", "amount": 3.2, "currency": "EUR", '
        '"type": "EXPENSE", "note": null, "confidence": 0.6}',
        "no json here either",
    )
    d = client.post("/receipt", files={"file": ("r.png", PNG, "image/png")}).json()
    assert d["amount"] == 3.2 and d["agrees"] is None and "labelled" not in d
    assert calls == ["one", "two", "two"]


def test_receipt_with_no_amount_is_422_with_the_partial_read(client, monkeypatch):
    _fake_model(monkeypatch, '{"vendor": "Kiosk", "amount": null}', '{"lines": []}')
    r = client.post("/receipt", files={"file": ("r.png", PNG, "image/png")})
    assert r.status_code == 422 and r.json()["partial"]["vendor"] == "Kiosk"


def test_coerce_receipt_normalises_and_rejects_wrong_types():
    import pytest

    d = S.coerce_receipt('noise {"vendor": "X", "date": "31/02/2031", "amount": -12.345, '
                         '"currency": "лв", "type": "refund", "confidence": 7, "extra": 1} noise')
    assert d["date"] is None            # not a calendar date
    assert d["amount"] == 12.35 or d["amount"] == 12.34   # positive, 2 dp
    assert d["currency"] == "BGN" and d["type"] == "EXPENSE" and d["confidence"] == 1.0
    assert "extra" not in d
    with pytest.raises(ValueError):
        S.coerce_receipt('{"vendor": 5, "amount": 1}')
    with pytest.raises(ValueError):
        S.coerce_receipt("no object at all")


def test_choose_payable_priority_ties_and_never_payable_labels():
    pick = S.choose_payable
    # a part payment beats a grand total, which beats a plain total
    assert pick([{"label": "Total", "amount": 10}, {"label": "Grand total", "amount": 12},
                 {"label": "Amount due now", "amount": 4}])["rule"] == "due_now"
    assert pick([{"label": "Total", "amount": 10}, {"label": "Grand total", "amount": 12}])["amount"] == 12
    # equal rank: the LATER line wins
    assert pick([{"label": "Total", "amount": 10}, {"label": "Total", "amount": 11}])["amount"] == 11
    # subtotal / VAT / tip / conversion can never be chosen; a bare deposit is an item
    assert pick([{"label": "Subtotal", "amount": 9}, {"label": "VAT", "amount": 1},
                 {"label": "Tip", "amount": 2}, {"label": "Security Deposit", "amount": 500}]) is None
    assert pick([]) is None and pick(None) is None


def test_broken_balance_chain_names_the_place_and_the_gap(client):
    d = _post_fixture(client, "revolut_broken.csv").json()
    brk = d["validation"]["chainBreak"]
    assert brk["date"] == "2031-07-08"
    assert round(brk["expected"] - brk["printed"], 2) == 10.00


def test_printed_totals_are_compared_to_the_cent():
    rows = [{"Amount": -60.0}, {"Amount": -40.0}, {"Amount": 250.5}]
    assert S.reconcile(rows, (100.0, 250.5))["ok"] is True
    assert S.reconcile(rows, (100.01, 250.5))["ok"] is False   # one cent off is a mismatch
    assert S.reconcile(rows, (100.0, 250.49))["ok"] is False
    assert S.reconcile([{"Amount": -0.1}, {"Amount": -0.2}], (0.3, 0.0))["ok"] is True  # float noise is not a gap
