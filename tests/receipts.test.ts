import { describe, expect, it } from "vitest";
import { buildReceiptRows, receiptTotals, type ReceiptTripLine, type ReceiptTxn } from "@/lib/receipts";

// Missing-receipt list: a bank row and a trip cost line for the same flight are
// one receipt, not two. Fold rule: same ≈EUR amount to the cent AND dates within
// 3 days; a receipt reference on EITHER side covers the folded row.

const txn = (over: Partial<ReceiptTxn> = {}): ReceiptTxn => ({
  id: "t1",
  date: "2031-09-10",
  merchant: "Aegean Airlines",
  amountEur: 214.5,
  amount: 214.5,
  currency: "EUR",
  account: "Business account 2",
  accountId: "acc-rev",
  category: "Travel",
  reason: "Studio One",
  receiptRef: null,
  ...over,
});

const line = (over: Partial<ReceiptTripLine> = {}): ReceiptTripLine => ({
  id: "l1",
  date: "2031-09-11",
  label: "LCA→FRA flight",
  amountEur: 214.5,
  amount: 214.5,
  currency: "EUR",
  tripName: "Lisbon Sep",
  status: "BOOKED",
  receiptUrl: null,
  ...over,
});

describe("buildReceiptRows — folding", () => {
  it("folds a trip line into the bank row when the amount matches and the dates are within 3 days", () => {
    const rows = buildReceiptRows([txn()], [line({ date: "2031-09-13" })]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      source: "txn",
      id: "t1",
      label: "Aegean Airlines",
      where: "Business account 2",
      reason: "Studio One",
      receipt: null,
      twin: { id: "l1", label: "LCA→FRA flight", receiptUrl: null },
    });
  });

  it("folds in either date direction (line before or after the row), inclusive of exactly 3 days", () => {
    expect(buildReceiptRows([txn({ date: "2031-09-10" })], [line({ date: "2031-09-07" })])).toHaveLength(1);
    expect(buildReceiptRows([txn({ date: "2031-09-10" })], [line({ date: "2031-09-13" })])).toHaveLength(1);
  });

  it("keeps the two apart when the dates are more than 3 days apart", () => {
    const rows = buildReceiptRows([txn({ date: "2031-09-10" })], [line({ date: "2031-09-14" })]);
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.source)).toEqual(["trip", "txn"]); // newest date first
    expect(rows.find((r) => r.source === "txn")?.twin).toBeNull();
    expect(rows.find((r) => r.source === "trip")).toMatchObject({ id: "l1", where: "Lisbon Sep", reason: "Work trip cost line" });
  });

  it("keeps them apart when the EUR amount differs by a cent or more, folds below half a cent", () => {
    expect(buildReceiptRows([txn({ amountEur: 214.5 })], [line({ amountEur: 214.51 })])).toHaveLength(2);
    expect(buildReceiptRows([txn({ amountEur: 214.5 })], [line({ amountEur: 214.504 })])).toHaveLength(1);
  });

  it("matches on the EUR amount only — a different native currency on the line still folds", () => {
    // Amex row in USD, trip line typed in EUR; both ≈ an amount. The fold keys on amountEur.
    const rows = buildReceiptRows([txn({ amount: 236.2, currency: "USD" })], [line({ amount: 214.5, currency: "EUR" })]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ amount: 236.2, currency: "USD", twin: { id: "l1" } });
  });

  it("does not fold a line whose date is unknown", () => {
    const rows = buildReceiptRows([txn()], [line({ date: null })]);
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.source === "trip")?.date).toBeNull();
  });

  it("uses each trip line at most once — two equal bank rows take two distinct lines", () => {
    const rows = buildReceiptRows(
      [txn({ id: "t1", date: "2031-09-10" }), txn({ id: "t2", date: "2031-09-10" })],
      [line({ id: "l1", date: "2031-09-10" }), line({ id: "l2", date: "2031-09-11" })],
    );
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.twin?.id).sort()).toEqual(["l1", "l2"]);
  });

  it("leaves the second equal bank row un-twinned when only one line exists", () => {
    const rows = buildReceiptRows([txn({ id: "t1" }), txn({ id: "t2" })], [line()]);
    expect(rows).toHaveLength(2);
    expect(rows.filter((r) => r.twin).map((r) => r.id)).toEqual(["t1"]);
  });
});

describe("buildReceiptRows — receipt coverage", () => {
  it("a receipt reference on the bank row covers the folded pair", () => {
    const rows = buildReceiptRows([txn({ receiptRef: "INV-0042" })], [line()]);
    expect(rows[0].receipt).toBe("INV-0042");
  });

  it("a receipt URL on the trip line covers the pair when the bank row has none", () => {
    const rows = buildReceiptRows([txn()], [line({ receiptUrl: "https://drive/receipt.pdf" })]);
    expect(rows[0].receipt).toBe("https://drive/receipt.pdf");
    expect(rows[0].twin?.receiptUrl).toBe("https://drive/receipt.pdf");
  });

  it("prefers the bank row's reference when both sides carry one", () => {
    const rows = buildReceiptRows([txn({ receiptRef: "INV-1" })], [line({ receiptUrl: "https://drive/x.pdf" })]);
    expect(rows[0].receipt).toBe("INV-1");
  });

  it("treats whitespace-only references as missing on both sides", () => {
    expect(buildReceiptRows([txn({ receiptRef: "   " })], [line({ receiptUrl: " " })])[0].receipt).toBeNull();
    expect(buildReceiptRows([], [line({ receiptUrl: "\t" })])[0].receipt).toBeNull();
    expect(buildReceiptRows([], [line({ receiptUrl: "https://drive/y.pdf" })])[0].receipt).toBe("https://drive/y.pdf");
  });
});

describe("buildReceiptRows — labelling and order", () => {
  it("names the business and falls back to a dash for a missing account", () => {
    const rows = buildReceiptRows([txn({ account: null })], []);
    expect(rows[0]).toMatchObject({ reason: "Studio One", where: "—" });
  });

  it("sorts newest first, undated lines last", () => {
    const rows = buildReceiptRows(
      [txn({ id: "a", date: "2031-08-01", amountEur: 1 }), txn({ id: "b", date: "2031-10-01", amountEur: 2 })],
      [line({ id: "c", date: "2031-09-01", amountEur: 3 }), line({ id: "d", date: null, amountEur: 4 })],
    );
    expect(rows.map((r) => r.id)).toEqual(["b", "c", "a", "d"]);
  });

  it("is empty for empty inputs", () => {
    expect(buildReceiptRows([], [])).toEqual([]);
  });
});

describe("receiptTotals", () => {
  it("counts and sums the uncovered rows and counts the covered ones", () => {
    const rows = buildReceiptRows(
      [txn({ id: "a", amountEur: 100, receiptRef: "ok" }), txn({ id: "b", date: "2031-09-01", amountEur: 50.25 })],
      [line({ id: "c", date: "2031-08-01", amountEur: 10.5 })],
    );
    expect(receiptTotals(rows)).toEqual({ missing: 2, missingEur: 60.75, covered: 1 });
    expect(receiptTotals([])).toEqual({ missing: 0, missingEur: 0, covered: 0 });
  });
});

describe("buildReceiptRows — attachments", () => {
  it("a stored file covers a bank row that has no reference", () => {
    const rows = buildReceiptRows([txn({ attachments: 2 })], []);
    expect(rows[0]).toMatchObject({ receipt: "2 attachments", attachments: 2, receiptRef: null });
    expect(receiptTotals(rows).missing).toBe(0);
  });
  it("no attachments and no reference stays missing", () => {
    const rows = buildReceiptRows([txn({ attachments: 0 })], []);
    expect(rows[0].receipt).toBeNull();
  });
});
