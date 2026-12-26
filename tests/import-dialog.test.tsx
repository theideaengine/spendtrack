// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CsvImportDialog } from "@/components/CsvImportDialog";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

const json = (body: object, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const rows = [
  { date: "2031-07-01", merchant: "Shop", amount: 60, currency: "EUR", type: "EXPENSE", rawCategory: null, note: null, source: "a.csv", suggestedCategoryId: null },
  { date: "2031-07-03", merchant: "Pay", amount: 250.5, currency: "EUR", type: "INCOME", rawCategory: null, note: null, source: "a.csv", suggestedCategoryId: null },
];

const twoAccounts = [
  { id: "acc-every", name: "Everyday account" },
  { id: "acc-card", name: "Credit card" },
] as unknown as Parameters<typeof CsvImportDialog>[0]["accounts"];

async function openWith(file: File, accounts: Parameters<typeof CsvImportDialog>[0]["accounts"] = []) {
  const user = userEvent.setup();
  const { container } = render(<CsvImportDialog categories={[]} accounts={accounts} onClose={() => {}} onImported={() => {}} />);
  await user.upload(container.querySelector('input[type="file"]') as HTMLInputElement, file);
  return user;
}

const okStatement = () =>
  json({ format: "x", label: "Example Bank", account: null, warnings: [], source: "ok.csv", rows, validation: { checked: true, ok: true, out: 60, in: 250.5, statementOut: 60, statementIn: 250.5, detail: "ok" } });

beforeEach(() => vi.restoreAllMocks());
afterEach(cleanup);

describe("import dialog and printed totals", () => {
  it("blocks a statement that does not add up: sentence shown, no table and no import button", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      json(
        {
          error: "x", blocked: true, label: "Example Bank", rows: [], warnings: [],
          validation: { checked: true, ok: false, out: 100.5, in: 250.5, statementOut: 100, statementIn: 250.5, detail: "out 100.5 vs 100" },
        },
        422,
      ),
    );
    await openWith(new File(["x"], "broken.csv", { type: "text/csv" }));
    const note = await screen.findByTestId("import-blocked");
    expect(note.textContent).toContain("cannot be imported");
    expect(note.textContent).toContain("the statement prints 100.00, the rows add up to 100.50, a gap of 0.50");
    expect(screen.queryByRole("button", { name: /^Import/ })).toBeNull();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.getByRole("button", { name: "Back" })).toBeTruthy();
  });

  it("imports a statement that matches", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(okStatement());
    await openWith(new File(["x"], "ok.csv", { type: "text/csv" }));
    const button = await screen.findByRole("button", { name: "Import 2" });
    expect((button as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByTestId("import-blocked")).toBeNull();
  });

  it("with accounts to choose from, waits for a choice before importing", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(okStatement()).mockResolvedValueOnce(json({ imported: 2 }));
    const user = await openWith(new File(["x"], "ok.csv", { type: "text/csv" }), twoAccounts);
    const button = (await screen.findByRole("button", { name: "Import 2" })) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    const picker = screen.getByTestId("review-account").querySelector("select") as HTMLSelectElement;
    expect(picker.value).toBe("__choose");
    await user.selectOptions(picker, "acc-card");
    expect(button.disabled).toBe(false);
    await user.click(button);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    const body = JSON.parse(String((fetchMock.mock.calls[1][1] as RequestInit).body));
    expect(body.accountId).toBe("acc-card");
  });

  it("'No account' stays a deliberate choice", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(okStatement()).mockResolvedValueOnce(json({ imported: 2 }));
    const user = await openWith(new File(["x"], "ok.csv", { type: "text/csv" }), twoAccounts);
    const button = (await screen.findByRole("button", { name: "Import 2" })) as HTMLButtonElement;
    await user.selectOptions(screen.getByTestId("review-account").querySelector("select") as HTMLSelectElement, "");
    await user.click(button);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(JSON.parse(String((fetchMock.mock.calls[1][1] as RequestInit).body)).accountId).toBeNull();
  });

  it("says plainly when a file has no totals to check against", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/import/statement")) return json({ fallback: "generic-csv" });
      return json({ rows, skipped: 0, detected: null });
    });
    await openWith(new File(["Date,Description,Amount\n2031-07-01,Shop,-60.00\n2031-07-03,Pay,250.50\n"], "plain.csv", { type: "text/csv" }));
    await waitFor(() => expect(screen.getByTestId("no-totals").textContent).toContain("no totals to check against"));
    expect((screen.getByRole("button", { name: /^Import/ }) as HTMLButtonElement).disabled).toBe(false);
  });
});
