#!/usr/bin/env python3
"""
Synthetic bank statements with known totals — including deliberately BROKEN ones.

The point is not "can it parse a good file". The whole safety claim of the statement
path is that a file which does not add up gets REJECTED rather than imported. That
claim is only worth anything if a corrupted file actually trips it, so half the
fixtures here are sabotaged on purpose:

  revolut_ok        - balance chain consistent      -> expect balance-chain OK
  revolut_broken    - one balance altered by 10.00  -> expect BALANCE-CHAIN MISMATCH
  t212_ok           - Trading 212 export            -> expect everything -> Transfers
"""
import csv
import io
import json
import os
import random

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "statements")

MERCHANTS = [
    ("Lidl Hometown", -42.18), ("Bolt Operations OU", -13.40),
    ("Netflix.com", -12.99), ("Example Petrol Station", -58.40),
    ("Payment from Client GmbH", 4800.00), ("Corner Store Ltd", -87.55),
    ("Wolt", -26.15), ("City Supermarket", -113.26),
    ("Spotify STOCKHOLM", -10.99), ("Interest on cash", 3.11),
]


def revolut_csv(rows, break_chain=False):
    """Revolut business export. `Balance` is a running total the parser replays."""
    buf = io.StringIO()
    w = csv.writer(buf, lineterminator="\n")
    w.writerow(["Date started (UTC)", "Date completed (UTC)", "State", "Description",
                "Reference", "Payment currency", "Total amount", "Balance", "Account"])
    bal = 12500.00
    out = []
    for i, (desc, amt) in enumerate(rows):
        bal = round(bal + amt, 2)
        out.append([f"2031-07-{i + 2:02d} 09:00:00", f"2031-07-{i + 2:02d} 09:05:00",
                    "COMPLETED", desc, "", "EUR", f"{amt:.2f}", f"{bal:.2f}", "Main"])
    if break_chain:
        # Sabotage: one balance no longer follows from the amount above it. This is
        # what a truncated download or an edited file looks like.
        out[len(out) // 2][7] = f"{float(out[len(out) // 2][7]) + 10.0:.2f}"
    # Export order is newest-first, which is what the parser expects.
    for r in reversed(out):
        w.writerow(r)
    return buf.getvalue()


def t212_csv():
    buf = io.StringIO()
    w = csv.writer(buf, lineterminator="\n")
    w.writerow(["Action", "Time", "Ticker", "No. of shares", "Price / share",
                "Currency (Total)", "Total", "Result"])
    data = [
        ("Deposit", "2031-07-02 10:00:00", "", "", "", "EUR", "2000.00", ""),
        ("Market buy", "2031-07-03 14:11:00", "ABC", "12", "142.10", "EUR", "1705.20", ""),
        ("Market sell", "2031-07-19 15:40:00", "ABC", "12", "151.55", "EUR", "1818.60", "113.40"),
        ("Interest on cash", "2031-07-31 23:00:00", "", "", "", "EUR", "3.11", ""),
        ("Card debit", "2031-07-15 08:00:00", "", "", "", "EUR", "2.99", ""),
        ("Withdrawal", "2031-07-28 11:00:00", "", "", "", "EUR", "500.00", ""),
    ]
    for r in data:
        w.writerow(r)
    return buf.getvalue()


def main():
    os.makedirs(OUT, exist_ok=True)
    random.seed(11)
    rows = MERCHANTS[:]
    truth = {}

    files = {
        "revolut_ok.csv": revolut_csv(rows),
        "revolut_broken.csv": revolut_csv(rows, break_chain=True),
        "trading212.csv": t212_csv(),
    }
    for name, body in files.items():
        with open(os.path.join(OUT, name), "w", encoding="utf-8", newline="") as fh:
            fh.write(body)

    out_sum = round(sum(-a for _, a in rows if a < 0), 2)
    in_sum = round(sum(a for _, a in rows if a > 0), 2)
    truth = {
        "revolut_ok.csv":     {"rows": len(rows), "out": out_sum, "in": in_sum, "chain": True},
        "revolut_broken.csv": {"rows": len(rows), "out": out_sum, "in": in_sum, "chain": False},
        "trading212.csv":     {"rows": 6, "allTransfersExceptInterestAndFee": True},
    }
    with open(os.path.join(HERE, "statements_truth.json"), "w", encoding="utf-8") as fh:
        json.dump(truth, fh, indent=1)
    for k, v in truth.items():
        print(f"  {k:22} {v}")
    print(f"\n3 statements -> {OUT}")


if __name__ == "__main__":
    main()
