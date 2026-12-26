/**
 * The keyword map is first-match-wins, so its ORDER is behaviour. Pinned after
 * 2031-09-03: the parsers label ATM rows "Cash withdrawal at <ATM>" and the
 * transfers rule (which contains the bare word "withdrawal") ranked first, so
 * real cash landed in an excluded category. A fix in one layer is only a fix
 * once the next layer agrees.
 */
import { describe, expect, it } from "vitest";
import { KEYWORDS, categoriseSlug, normalizeMerchant, suggestCategoryId } from "@/lib/categorise";

describe("categoriseSlug", () => {
  it("routes an ATM row to cash even though the transfers rule matches 'withdrawal'", () => {
    expect(categoriseSlug("Cash withdrawal at Atm 0001 Main Street HOMETOWN")).toBe("cash");
    expect(categoriseSlug("Atm 3673 Central Branch")).toBe("cash");
    expect(categoriseSlug("Geldautomat Hamburg")).toBe("cash");
  });

  it("files only moves between own accounts as transfers", () => {
    for (const own of ["TRANSFER BETWEEN OWN ACCOUNTS", "Top-up by card", "Umbuchung eigenes Konto", "PAYMENT RECEIVED - THANK YOU", "ZAHLUNG ERHALTEN. BESTEN DANK.", "Sent money to Trading 212 Markets Limited"]) {
      expect(categoriseSlug(own), own).toBe("transfers");
    }
  });

  // Transfers is left out of every total. German banks print these words on rent and salary.
  it("never hides a direct debit, a credit or a payment to somebody in transfers", () => {
    for (const real of ["SEPA-Lastschrift Hausverwaltung", "Gutschrift Gehalt Muster GmbH", "Dauerauftrag Miete", "Sent money to Sample Vendor", "Received money from Example User", "Geld überwiesen an Example User"]) {
      expect(categoriseSlug(real), real).not.toBe("transfers");
    }
  });

  it("does not find a short shop name inside another word", () => {
    expect(categoriseSlug("Garibaldi")).toBeNull();
    expect(categoriseSlug("Fernando Lopes")).toBeNull();
    expect(categoriseSlug("ALDI SUED")).toBe("groceries");
    expect(categoriseSlug("FREENOW TAXI HAMBURG")).toBe("transport");
    expect(categoriseSlug("Sent money to TAXIADVISER LIMITED")).toBeNull();
  });

  it("keeps loan, insurance and cash ahead of transfers in the precedence list", () => {
    const order = KEYWORDS.map(([, slug]) => slug);
    for (const slug of ["loan", "insurance", "cash"]) {
      expect(order.indexOf(slug)).toBeLessThan(order.indexOf("transfers"));
    }
  });

  it("knows tax offices in several languages", () => {
    for (const t of ["Finanzamt Hamburg", "HMRC SELF ASSESSMENT"]) expect(categoriseSlug(t), t).toBe("tax");
  });

  // The payee of an instalment is often the account holder; it must not read as a transfer.
  it("routes a loan instalment to loan in either word order", () => {
    expect(categoriseSlug("LOAN REPAYMENT 0000000000000000 — EXAMPLE LTD")).toBe("loan");
    expect(categoriseSlug("EXAMPLE LTD MORTGAGE REPAYMENT")).toBe("loan");
  });

  it("has no control bytes hiding inside a pattern", () => {
    for (const [re, slug] of KEYWORDS) {
      expect(new RegExp("[\\x00-\\x1f]").test(re.source), slug).toBe(false);
    }
  });

  it("returns null for an unknown merchant", () => {
    expect(categoriseSlug("SAMPLE PERSON NAME")).toBeNull();
  });
});

describe("suggestCategoryId (shared by the app routes and the CLI importer)", () => {
  const rules = [
    { matchText: "bolt", categoryId: "c-dining" },
    { matchText: "landlord example holdings", categoryId: "c-rent" },
  ];

  it("prefers an exact normalised match, then a rule contained in the merchant", () => {
    expect(suggestCategoryId("Bolt", rules)).toBe("c-dining");
    expect(suggestCategoryId("BOLT OPERATIONS OU TALLINN", rules)).toBe("c-dining");
    expect(suggestCategoryId("Sent money to landlord example holdings", rules)).toBe("c-rent");
    expect(suggestCategoryId("Lidl", rules)).toBeNull();
    expect(suggestCategoryId("", rules)).toBeNull();
  });

  // The reverse direction (rule text CONTAINS the merchant) let the Trading 212
  // merchant "Deposit" match a "carshare deposit" rule — a broker deposit as spend.
  it("never matches a rule that merely contains the merchant", () => {
    const r = [{ matchText: "carshare deposit", categoryId: "c-transport" }];
    expect(suggestCategoryId("Deposit", r)).toBeNull();
    expect(suggestCategoryId("Landlord Example", rules)).toBeNull();
  });

  it("matches whole words only", () => {
    expect(suggestCategoryId("BOLTON WANDERERS SHOP", rules)).toBeNull();
  });

  it("picks the longest matching rule, whatever order the DB returned them in", () => {
    const a = { matchText: "bolt", categoryId: "c-dining" };
    const b = { matchText: "bolt rides", categoryId: "c-transport" };
    expect(suggestCategoryId("BOLT RIDES TALLINN", [a, b])).toBe("c-transport");
    expect(suggestCategoryId("BOLT RIDES TALLINN", [b, a])).toBe("c-transport");
    const x = { matchText: "aaa shop", categoryId: "c-x" };
    const y = { matchText: "shop bbb", categoryId: "c-y" };
    expect(suggestCategoryId("aaa shop bbb", [x, y])).toBe(suggestCategoryId("aaa shop bbb", [y, x]));
  });

  it("still matches a rule that learnMerchantRule cut at 60 characters mid-word", () => {
    const cut = "received money from sample payments foundation account with ";
    expect(cut.length).toBe(60);
    expect(
      suggestCategoryId("Received money from Sample Payments Foundation Account with reference X1", [
        { matchText: cut, categoryId: "c-transfers" },
      ]),
    ).toBe("c-transfers");
  });

  it("normalises punctuation and whitespace the way learnMerchantRule stores keys", () => {
    expect(normalizeMerchant("  SHOP.EXAMPLE    INTERNET ")).toBe("shop example internet");
  });
});

describe("Bolt is a food delivery — every row ", () => {
  it("coded, uncoded and bare Bolt rows are all dining, never transport", () => {
    for (const m of [
      "BOLT.EUO0000000001 Tallinn EE Visa B",
      "BOLT.EU/S/0000000002 Tallinn EE Visa B",
      "BOLT.EUD0000000003 Tallinn EE Visa B",
      "BOLT OPERATIONS OU      TALLINN",
      "Bolt",
    ]) {
      expect(categoriseSlug(m)).toBe("dining");
    }
  });
  it("does not claim a merchant that merely starts with the word", () => {
    expect(categoriseSlug("BOLTON WANDERERS SHOP")).not.toBe("dining");
  });
});
