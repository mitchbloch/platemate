import { describe, expect, it } from "vitest";
import { formatWeekLabel, isWeekStart, nameWeek, readPickedWeek, shiftWeek } from "../weekDates";

describe("weekDates", () => {
  it("accepts only real Sundays", () => {
    expect(isWeekStart("2026-12-27")).toBe(true);
    for (const bad of ["2026-12-28", "2026-02-30", "2026-13-01", "26-12-27", "2026-12-27T00:00", "", null, undefined, 5]) {
      expect(isWeekStart(bad)).toBe(false);
    }
  });
  it("shifts across DST changes and year ends", () => {
    expect(shiftWeek("2026-03-01", 1)).toBe("2026-03-08");
    expect(shiftWeek("2026-10-25", 2)).toBe("2026-11-08");
    expect(shiftWeek("2026-12-27", 1)).toBe("2027-01-03");
    expect(shiftWeek("2027-01-03", -1)).toBe("2026-12-27");
  });
  it("labels the week without a timezone shift", () => {
    expect(formatWeekLabel("2026-09-13")).toBe("Week of Sep 13");
  });
  it("names a week as you'd say it", () => {
    expect(nameWeek("2026-12-27", "2026-12-27")).toBe("this week");
    expect(nameWeek("2027-01-03", "2026-12-27")).toBe("next week");
    expect(nameWeek("2027-01-10", "2026-12-27")).toBe("the week of Jan 10");
    expect(nameWeek("2026-12-20", "2026-12-27")).toBe("the week of Dec 20");
  });
  it("ignores a tampered or missing cookie", () => {
    const jar = (value?: string) => ({ get: () => (value === undefined ? undefined : { value }) });
    expect(readPickedWeek(jar("2026-12-27"))).toBe("2026-12-27");
    expect(readPickedWeek(jar("2026-12-26"))).toBeNull();
    expect(readPickedWeek(jar("x; drop"))).toBeNull();
    expect(readPickedWeek(jar())).toBeNull();
  });
});
