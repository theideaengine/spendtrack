import { describe, expect, it } from "vitest";
import { payeeKey } from "../src/lib/unusual-data";

describe("payeeKey (new-merchant check)", () => {
  it("treats a changed bank spelling of the same payee as one payee (rent)", () => {
    const old = payeeKey("Sent money to landlord example");
    expect(payeeKey("Sent money to LANDLORD EXAMPLE LTD")).toBe(old);
    expect(payeeKey("Geld überwiesen an landlord example")).toBe(old);
  });
  it("ignores the Revolut Business prefix and the reference after the dot", () => {
    expect(payeeKey("MOS To TAXIADVISER LIMITED • EST-000789")).toBe(payeeKey("MOS To TAXIADVISER LIMITED • EST-000227"));
  });
  it("keeps different payees apart", () => {
    expect(payeeKey("Sent money to Sample Person Three")).not.toBe(payeeKey("Sent money to Sample Media GmbH"));
  });
});
