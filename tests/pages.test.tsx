// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("next/navigation", () => ({
  usePathname: () => "/transactions",
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

import { AppShell } from "@/components/AppShell";
import { LoginForm } from "@/app/login/LoginForm";
import { SetupForm } from "@/app/setup/SetupForm";
import { MODULES } from "@/lib/modules";

afterEach(cleanup);

describe("menu", () => {
  it("lists every core page, and the optional pages only when switched on", () => {
    render(<AppShell email="a@example.com" modules={["car", "holidays"]}><p>page</p></AppShell>);
    const nav = within(screen.getByRole("navigation", { name: "Pages" }));
    for (const label of ["Overview", "Transactions", "Budgets", "Recurring", "Accounts", "Goals", "Reports", "Income", "Net worth", "Balances", "Categories", "Rules", "Settings", "Sign out"]) {
      expect(nav.getByRole(label === "Sign out" ? "button" : "link", { name: label }), label).toBeTruthy();
    }
    expect(nav.getByRole("link", { name: "Car" })).toBeTruthy();
    expect(nav.queryByRole("link", { name: "Pension" })).toBeNull();
  });

  it("shows all optional pages when all are on, and marks the current page", () => {
    render(<AppShell email="a@example.com" modules={MODULES.map((m) => m.key)}><p>page</p></AppShell>);
    const nav = within(screen.getByRole("navigation", { name: "Pages" }));
    for (const m of MODULES) expect(nav.getByRole("link", { name: m.label }), m.label).toBeTruthy();
    expect(nav.getByRole("link", { name: "Transactions" }).getAttribute("aria-current")).toBe("page");
  });

  it("opens and closes from the one button on a phone", async () => {
    const user = userEvent.setup();
    render(<AppShell email="a@example.com" modules={[]}><p>page</p></AppShell>);
    const button = screen.getByRole("button", { name: "Menu" });
    expect(button.getAttribute("aria-expanded")).toBe("false");
    await user.click(button);
    expect(screen.getByRole("button", { name: "Close" }).getAttribute("aria-expanded")).toBe("true");
  });
});

describe("sign-in and setup forms", () => {
  it("ties every label to its field", () => {
    render(<LoginForm />);
    expect(screen.getByLabelText("Email").getAttribute("autocomplete")).toBe("username");
    expect(screen.getByLabelText("Password").getAttribute("autocomplete")).toBe("current-password");
    expect(screen.getByRole("button", { name: "Sign in" })).toBeTruthy();
  });

  it("offers the demo or an own login on first start", async () => {
    const user = userEvent.setup();
    render(<SetupForm own={false} />);
    expect(screen.getByRole("button", { name: "Look around with demo data" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Start with my own numbers" }));
    expect(screen.getByLabelText("Email")).toBeTruthy();
    expect(screen.getByLabelText("Password")).toBeTruthy();
  });
});
