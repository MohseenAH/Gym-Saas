import { describe, it, expect } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Home, Zap } from "lucide-react";
import { OptionTileGroup } from "@/components/ui/option-tile-group";
import {
  sanitizeMoneyInput,
  stepMoneyValue,
} from "@/components/ui/money-input";
import {
  formatDisplayDDMMYYYY,
  formatISODate,
  getCalendarGrid,
  isDateDisabled,
  parseISODate,
} from "@/components/ui/date-picker";

describe("MoneyInput helpers", () => {
  it("steps empty value by +100 or clamps at min", () => {
    expect(stepMoneyValue("", 100)).toBe("100");
    expect(stepMoneyValue("", -100)).toBe("0");
    expect(stepMoneyValue("", 100, { min: 200 })).toBe("200");
  });

  it("steps odd rupee amounts freely by ±100 without rounding to multiples", () => {
    expect(stepMoneyValue("499", 100)).toBe("599");
    expect(stepMoneyValue("499", -100)).toBe("399");
    expect(stepMoneyValue("1250.5", 100)).toBe("1350.5");
  });

  it("clamps cleanly at min and max bounds", () => {
    expect(stepMoneyValue("50", -100, { min: 0 })).toBe("0");
    expect(stepMoneyValue("4450", 100, { max: 4500 })).toBe("4500");
    expect(stepMoneyValue("4500", 100, { max: 4500 })).toBe("4500");
  });

  it("sanitizes free typing while keeping up to 2 decimal places", () => {
    expect(sanitizeMoneyInput("₹1,250.759")).toBe("1250.75");
    expect(sanitizeMoneyInput("499")).toBe("499");
    expect(sanitizeMoneyInput("12.3.4")).toBe("12.34");
  });
});

describe("DatePicker pure IST calendar helpers", () => {
  it("parses and validates strict YYYY-MM-DD without UTC shifts", () => {
    expect(parseISODate("2026-12-27")).toEqual({ year: 2026, month: 12, day: 27 });
    expect(parseISODate("2026-02-29")).toBeNull(); // 2026 is not a leap year
    expect(parseISODate("2024-02-29")).toEqual({ year: 2024, month: 2, day: 29 });
    expect(parseISODate("27-12-2026")).toBeNull();
  });

  it("converts YYYY-MM-DD to DD-MM-YYYY display accurately", () => {
    expect(formatDisplayDDMMYYYY("2026-12-27")).toBe("27-12-2026");
    expect(formatDisplayDDMMYYYY("2026-01-05")).toBe("05-01-2026");
    expect(formatDisplayDDMMYYYY("")).toBe("");
    expect(formatISODate(2026, 1, 5)).toBe("2026-01-05");
  });

  it("builds a complete 7-column calendar grid covering the entire month", () => {
    const grid = getCalendarGrid(2026, 12);
    expect(grid.length % 7).toBe(0);
    const inMonth = grid.filter((c) => c.inCurrentMonth);
    expect(inMonth).toHaveLength(31);
    expect(inMonth[0].iso).toBe("2026-12-01");
    expect(inMonth[30].iso).toBe("2026-12-31");
  });

  it("checks min/max date bounds lexicographically in IST", () => {
    expect(isDateDisabled("2026-12-26", "2026-12-27", "2026-12-31")).toBe(true);
    expect(isDateDisabled("2026-12-27", "2026-12-27", "2026-12-31")).toBe(false);
    expect(isDateDisabled("2027-01-01", "2026-12-27", "2026-12-31")).toBe(true);
  });
});

describe("OptionTileGroup React element rendering", () => {
  it("renders instantiated Lucide JSX icons cleanly without {$$typeof, render} errors", () => {
    const html = renderToStaticMarkup(
      createElement(OptionTileGroup, {
        options: [
          {
            value: "rent",
            label: "Rent",
            icon: createElement(Home, { className: "w-3.5 h-3.5", "aria-hidden": true }),
          },
          {
            value: "electricity",
            label: "Electricity",
            icon: createElement(Zap, { className: "w-3.5 h-3.5", "aria-hidden": true }),
          },
        ],
        value: "rent",
        onChange: () => {},
        columns: 2,
        ariaLabel: "Expense category",
      })
    );
    expect(html).toContain('role="radiogroup"');
    expect(html).toContain("Rent");
    expect(html).toContain("Electricity");
    expect(html).toContain("<svg");
  });
});
