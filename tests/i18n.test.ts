import { afterEach, describe, expect, it } from "vitest";
import { isValidElement } from "react";
import { LANGUAGES, LANGUAGE_CODES, lazy, setLanguage, tr, trn, trx } from "@/lib/i18n";
import { codeLabel, codeLabelLower, monthName } from "@/lib/labels";
import { fromAcceptLanguage, inEveryLanguage, MESSAGES } from "@/lib/language";
import { formatMoney } from "@/lib/utils";
import { setMainCurrency } from "@/lib/currency";
import { slugToCategoryId } from "@/lib/categorise";
import { collectKeys } from "../scripts/i18n-keys.mjs";

afterEach(() => {
  setLanguage("en", {});
  setMainCurrency("EUR");
});

const holes = (text: string) => [...text.matchAll(/\{([A-Za-z0-9]+)\}/g)].map((m) => m[1]).sort();
const keys = collectKeys();
const others = LANGUAGE_CODES.filter((c) => c !== "en");

describe.each(others)("%s", (code) => {
  const messages = MESSAGES[code];
  it("has every text of the app and nothing else", () => {
    expect([...keys.keys()].filter((k) => !Object.hasOwn(messages, k))).toEqual([]);
    expect(Object.keys(messages).filter((k) => !keys.has(k))).toEqual([]);
  });

  it("keeps every {placeholder}, and has the plural forms of the language", () => {
    const wrong: string[] = [];
    // "many" of Spanish, French, Italian and Portuguese starts at a million: "other" covers it.
    const forms = new Intl.PluralRules(LANGUAGES[code].locale).resolvedOptions().pluralCategories.filter((f) => f !== "many" || code === "ru");
    for (const [key, { plural }] of keys) {
      const value = messages[key];
      if (value === undefined) continue;
      if ((typeof value === "object") !== (plural !== null)) wrong.push(`${key}: ${plural ? "needs" : "must not have"} plural forms`);
      else if (typeof value === "object") {
        for (const f of forms) if (!value[f]) wrong.push(`${key}: no "${f}"`);
        // A form for exactly one thing may say "one day" without the number.
        for (const [f, text] of Object.entries(value)) if (holes(text).join() !== holes(key).join() && !(f === "one" && holes(plural!).join() === holes(text).join())) wrong.push(`${key} (${f}): ${text}`);
      } else if (!value.trim() || holes(value).join() !== holes(key).join()) wrong.push(`${key}: ${value}`);
    }
    expect(wrong).toEqual([]);
  });
});

describe("texts", () => {
  it("falls back to English, fills placeholders and keeps the spaces around a text", () => {
    setLanguage("de", { "Delete {name}?": "{name} löschen?" });
    expect(tr("Delete {name}?", { name: "Bank" })).toBe("Bank löschen?");
    expect(tr(" Delete {name}? ", { name: "$&" })).toBe(" $& löschen? ");
    expect(tr("Not translated {x}", { x: false })).toBe("Not translated ");
    expect(tr("constructor")).toBe("constructor");
  });

  it("puts elements where the translation wants them", () => {
    setLanguage("de", { "Read {link} now": "Jetzt {link} lesen" });
    const node = trx("Read {link} now", { link: "X" });
    expect(isValidElement<{ children: unknown[] }>(node) && node.props.children).toEqual(["Jetzt ", "X", " lesen"]);
  });

  it("uses the plural form of the language", () => {
    const n = (count: number) => trn("{n} day", "{n} days", count, { n: count });
    expect([0, 1, 2].map(n)).toEqual(["0 days", "1 day", "2 days"]);
    setLanguage("ru", { "{n} days": { one: "{n} день", few: "{n} дня", many: "{n} дней", other: "{n} дня" } });
    expect([1, 2, 5, 21].map(n)).toEqual(["1 день", "2 дня", "5 дней", "21 день"]);
  });

  it("translates a constant when it is read, not when it is made", () => {
    const list = lazy([{ key: "car", label: "Car" }]);
    expect(list[0].label).toBe("Car");
    setLanguage("de", { Car: "Auto" });
    expect(list.map((m) => `${m.key} ${m.label}`)).toEqual(["car Auto"]);
  });
});

describe("dates, numbers and codes", () => {
  it("writes money the way the language does, and rupees in lakh and crore", () => {
    const plain = (s: string) => s.replace(/\s/g, " ");
    expect(formatMoney(1234567.5)).toBe("€1,234,567.50");
    setMainCurrency("INR");
    expect(formatMoney(1234567.5)).toBe("₹12,34,567.50");
    setLanguage("hi", {});
    expect(formatMoney(1234567.5)).toBe("₹12,34,567.50");
    setMainCurrency("EUR");
    setLanguage("de", {});
    expect(plain(formatMoney(1234567.5))).toBe("1.234.567,50 €");
  });

  it("names months and database codes", () => {
    expect([monthName(8), monthName(8, "long"), codeLabel("PAID"), codeLabelLower("PAID"), codeLabel("SOMETHING")]).toEqual(["Sep", "September", "Paid", "paid", "Something"]);
    setLanguage("fr", MESSAGES.fr);
    expect(monthName(7, "long")).toBe("août");
  });
});

describe("which language", () => {
  it("takes the first one of the browser that the app has", () => {
    expect(fromAcceptLanguage("de-AT,de;q=0.9,en;q=0.8")).toBe("de");
    expect(fromAcceptLanguage("pt-PT")).toBe("pt-BR");
    expect(fromAcceptLanguage("zh-TW,zh;q=0.9")).toBe("zh-CN");
    expect(fromAcceptLanguage("sv,en;q=0.5,ja;q=0.9")).toBe("ja");
    expect(fromAcceptLanguage("sv")).toBe("en");
    expect(fromAcceptLanguage(null)).toBe("en");
  });

  it("still finds a default category that was created in another language", () => {
    const german = inEveryLanguage("Groceries")[LANGUAGE_CODES.indexOf("de")] ?? "";
    expect(slugToCategoryId("groceries", [{ id: "a", name: "Groceries" }])).toBe("a");
    expect(slugToCategoryId("groceries", [{ id: "b", name: german }])).toBe("b");
  });
});
