/** Stored dates are shown as stored, and month-end bills keep their day. */
import { afterEach, describe, expect, it } from "vitest";
import { anchorDayOf, formatDate, formatDateShort } from "@/lib/utils";

const zone = process.env.TZ;
afterEach(() => {
  if (zone === undefined) delete process.env.TZ;
  else process.env.TZ = zone;
});

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

describe("stored dates", () => {
  it("are not the day before west of Greenwich", () => {
    process.env.TZ = "America/New_York";
    expect(formatDate("2026-12-01T00:00:00.000Z")).toBe("01 Dec 2026");
    expect(formatDateShort("2026-12-01")).toBe("01 Dec");
  });
});

describe("month-end bills", () => {
  it("finds the day a short month cut off", () => {
    expect(anchorDayOf(day("2031-02-28"), [day("2031-01-31")])).toBe(31);
    expect(anchorDayOf(day("2031-04-30"), [day("2031-03-31"), day("2031-02-28")])).toBe(31);
    expect(anchorDayOf(day("2031-02-28"), [day("2031-01-28")])).toBe(28);
    expect(anchorDayOf(day("2031-02-28"), [])).toBe(28);
    expect(anchorDayOf(day("2031-03-15"), [day("2031-01-31")])).toBe(15);
  });
});
