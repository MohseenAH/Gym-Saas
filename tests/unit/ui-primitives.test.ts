import { describe, it, expect, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "fs";
import path from "path";
import {
  CurrencyInput,
  DateInput,
  stepCurrencyValue,
  resolveDateConstraintBounds,
} from "@/components/ui/form-field";
import { getISTDateString } from "@/lib/utils";
import {
  acquireBodyScrollLock,
  getActiveBodyScrollLockCount,
} from "@/components/ui/scroll-lock";

describe("Overlay scroll-lock reference counting (scroll-lock.ts)", () => {
  it("handles nested normal release (inner then outer), reverse-order release (outer then inner), and idempotent double-release", () => {
    const fakeBody = { style: { overflow: "auto" } };
    const prevDoc = (globalThis as unknown as { document?: unknown }).document;
    (globalThis as unknown as { document: unknown }).document = { body: fakeBody };

    try {
      expect(getActiveBodyScrollLockCount()).toBe(0);

      // 1) Normal nested close: outer locks -> inner locks -> inner closes -> outer closes
      const releaseOuter = acquireBodyScrollLock();
      expect(fakeBody.style.overflow).toBe("hidden");
      expect(getActiveBodyScrollLockCount()).toBe(1);

      const releaseInner = acquireBodyScrollLock();
      expect(fakeBody.style.overflow).toBe("hidden");
      expect(getActiveBodyScrollLockCount()).toBe(2);

      releaseInner();
      expect(fakeBody.style.overflow).toBe("hidden");
      expect(getActiveBodyScrollLockCount()).toBe(1);

      // Double-release is an idempotent no-op
      releaseInner();
      expect(fakeBody.style.overflow).toBe("hidden");
      expect(getActiveBodyScrollLockCount()).toBe(1);

      releaseOuter();
      expect(fakeBody.style.overflow).toBe("auto"); // restores EXACT original overflow
      expect(getActiveBodyScrollLockCount()).toBe(0);

      // 2) Reverse-order close: outer closes while inner is still open
      fakeBody.style.overflow = "";
      const rOuter2 = acquireBodyScrollLock();
      const rInner2 = acquireBodyScrollLock();
      rOuter2();
      expect(fakeBody.style.overflow).toBe("hidden");
      expect(getActiveBodyScrollLockCount()).toBe(1);

      rInner2();
      expect(fakeBody.style.overflow).toBe("");
      expect(getActiveBodyScrollLockCount()).toBe(0);

      // Extra call never drives count negative
      rInner2();
      expect(getActiveBodyScrollLockCount()).toBe(0);
    } finally {
      (globalThis as unknown as { document?: unknown }).document = prevDoc;
    }
  });
});

describe("Z-index layering & portal contracts", () => {
  const root = path.resolve(__dirname, "../..");
  const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");

  it("keeps app-shell <main> free of z-10 stacking traps and portals all modals above topbar z-30", () => {
    const shellSrc = read("components/layout/app-shell.tsx");
    expect(shellSrc).toContain("isolate");
    expect(shellSrc).not.toContain('<main className="relative z-10');
    expect(shellSrc).not.toContain("-z-10");

    const dialogSrc = read("components/ui/responsive-dialog.tsx");
    expect(dialogSrc).toContain("createPortal(");
    expect(dialogSrc).toContain("useBodyScrollLock");
    expect(dialogSrc).toContain("z-[80]");

    expect(read("components/attendance/staff-checkin-client.tsx")).toContain("createPortal(");
    expect(read("components/layout/help-support-modal.tsx")).toContain("createPortal(");
    expect(read("components/portal/pay-dues-modal.tsx")).toContain("createPortal(");
  });
});

describe("CurrencyInput integrated stepper & integer-paise math", () => {
  it("handles empty input, ₹450 -> ₹550, ₹1250.50 -> ₹1350.50, large INR, and min/max clamping", () => {
    expect(stepCurrencyValue({ currentValue: "", direction: 1, minAmount: 0 })).toBe("100");
    expect(stepCurrencyValue({ currentValue: "", direction: 1, minAmount: 250 })).toBe("250");
    expect(stepCurrencyValue({ currentValue: "", direction: 1, minAmount: 0, maxAmount: 50 })).toBe(
      "50"
    );
    expect(stepCurrencyValue({ currentValue: "450", direction: 1, minAmount: 0 })).toBe("550");
    expect(stepCurrencyValue({ currentValue: "1250.50", direction: 1, minAmount: 0 })).toBe(
      "1350.50"
    );
    expect(stepCurrencyValue({ currentValue: "1250.50", direction: -1, minAmount: 0 })).toBe(
      "1150.50"
    );
    expect(stepCurrencyValue({ currentValue: "9999900", direction: 1, minAmount: 0 })).toBe(
      "10000000"
    );
    expect(stepCurrencyValue({ currentValue: "50", direction: -1, minAmount: 0 })).toBe("0");
    expect(stepCurrencyValue({ currentValue: "0", direction: -1, minAmount: 0 })).toBe("0");
    expect(
      stepCurrencyValue({
        currentValue: "1200",
        direction: 1,
        minAmount: 0,
        maxAmount: 1250,
      })
    ).toBe("1250");
    // Strict partial cap (e.g. netPayable 1500 => maxPartial 1499.99)
    expect(
      stepCurrencyValue({
        currentValue: "1400",
        direction: 1,
        minAmount: 0,
        maxAmount: 1499.99,
      })
    ).toBe("1499.99");
  });

  it("guards against non-positive step amounts, NaN bounds, and inverted min > max", () => {
    expect(stepCurrencyValue({ currentValue: "450", direction: 1, stepAmount: 0 })).toBe("450");
    expect(stepCurrencyValue({ currentValue: "450", direction: 1, stepAmount: -100 })).toBe("450");
    expect(stepCurrencyValue({ currentValue: "450", direction: 1, stepAmount: Number.NaN })).toBe(
      "450"
    );
    expect(
      stepCurrencyValue({
        currentValue: "450",
        direction: 1,
        minAmount: 500,
        maxAmount: 200,
      })
    ).toBe("450");
    expect(
      stepCurrencyValue({
        currentValue: "450",
        direction: 1,
        minAmount: Number.NaN,
        maxAmount: Number.POSITIVE_INFINITY,
      })
    ).toBe("550");
  });

  it("renders integrated vertical chevrons automatically when onValueChange is supplied and no +/- labels", () => {
    const html = renderToStaticMarkup(
      React.createElement(CurrencyInput, {
        value: "450",
        minAmount: 0,
        maxAmount: 1250,
        onValueChange: vi.fn(),
      })
    );

    expect(html).toContain('aria-label="Increase amount by ₹100"');
    expect(html).toContain('aria-label="Decrease amount by ₹100"');
    expect(html).toContain('type="button"');
    expect(html).not.toContain("+100");
    expect(html).not.toContain("-100");
    expect(html).toContain("border-l border-border/80");
  });

  it("disables stepper buttons in disabled, readOnly, and at-bound states", () => {
    const disabledHtml = renderToStaticMarkup(
      React.createElement(CurrencyInput, {
        value: "450",
        showStepper: true,
        disabled: true,
        onValueChange: vi.fn(),
      })
    );
    expect((disabledHtml.match(/disabled=""/g) || []).length).toBeGreaterThanOrEqual(3);

    const readOnlyHtml = renderToStaticMarkup(
      React.createElement(CurrencyInput, {
        value: "450",
        showStepper: true,
        readOnly: true,
        onValueChange: vi.fn(),
      })
    );
    expect((readOnlyHtml.match(/disabled=""/g) || []).length).toBe(2);

    const atMaxHtml = renderToStaticMarkup(
      React.createElement(CurrencyInput, {
        value: "1250",
        showStepper: true,
        minAmount: 0,
        maxAmount: 1250,
        onValueChange: vi.fn(),
      })
    );
    expect(atMaxHtml).toMatch(/aria-label="Increase amount by ₹100"[^>]*disabled=""/);
    expect(atMaxHtml).not.toMatch(/aria-label="Decrease amount by ₹100"[^>]*disabled=""/);
  });

  it("keeps backward compatibility for onChange-only consumers without rendering a stepper", () => {
    const html = renderToStaticMarkup(
      React.createElement(CurrencyInput, {
        value: "450",
        onChange: vi.fn(),
      })
    );
    expect(html).not.toContain('aria-label="Increase amount by ₹100"');
    expect(html).not.toContain('aria-label="Decrease amount by ₹100"');
  });

  it("prevents duplicate native number increments on keyboard ArrowUp/ArrowDown", () => {
    const onValueChange = vi.fn();
    const renderFn = (
      CurrencyInput as unknown as {
        render: (
          props: Record<string, unknown>,
          ref: React.Ref<HTMLInputElement>
        ) => React.ReactElement<{ children: React.ReactNode }>;
      }
    ).render;
    const element = renderFn(
      { value: "450", showStepper: true, minAmount: 0, onValueChange },
      null
    );

    const inputEl = React.Children.toArray(element.props.children).find(
      (child) => React.isValidElement(child) && child.type === "input"
    ) as React.ReactElement<{
      onKeyDown: (e: { key: string; defaultPrevented: boolean; preventDefault: () => void }) => void;
    }>;

    const preventDefault = vi.fn();
    inputEl.props.onKeyDown({ key: "ArrowUp", defaultPrevented: false, preventDefault });
    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(onValueChange).toHaveBeenCalledTimes(1);
    expect(onValueChange).toHaveBeenCalledWith("550");

    preventDefault.mockClear();
    onValueChange.mockClear();
    inputEl.props.onKeyDown({ key: "ArrowDown", defaultPrevented: false, preventDefault });
    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(onValueChange).toHaveBeenCalledTimes(1);
    expect(onValueChange).toHaveBeenCalledWith("350");
  });
});

describe("DateInput presets & IST midnight boundaries", () => {
  it("computes IST YYYY-MM-DD accurately across UTC midnight boundary", () => {
    // 2026-12-28T20:00:00Z === 2026-12-29 01:30 AM IST
    expect(getISTDateString("2026-12-28T20:00:00Z")).toBe("2026-12-29");
    // 2026-12-28T18:29:59Z === 2026-12-28 23:59:59 IST
    expect(getISTDateString("2026-12-28T18:29:59Z")).toBe("2026-12-28");
  });

  it("applies preset bounds cleanly, exempts DOB from 2025 floor, and gives explicit min/max precedence", () => {
    expect(resolveDateConstraintBounds("any", undefined, undefined, "2026-12-28")).toEqual({
      min: undefined,
      max: undefined,
    });
    expect(
      resolveDateConstraintBounds("operational", undefined, undefined, "2026-12-28")
    ).toEqual({
      min: "2025-01-01",
      max: undefined,
    });
    expect(
      resolveDateConstraintBounds("past_or_today", undefined, undefined, "2026-12-28")
    ).toEqual({
      min: "2025-01-01",
      max: "2026-12-28",
    });
    expect(resolveDateConstraintBounds("dob", undefined, undefined, "2026-12-28")).toEqual({
      min: undefined,
      max: "2026-12-28",
    });
    expect(
      resolveDateConstraintBounds("today_or_future", undefined, undefined, "2026-12-28")
    ).toEqual({
      min: "2026-12-28",
      max: undefined,
    });
    expect(
      resolveDateConstraintBounds("past_or_today", "2024-06-01", "2027-01-01", "2026-12-28")
    ).toEqual({
      min: "2024-06-01",
      max: "2027-01-01",
    });
  });

  it("relaxes preset bounds for loaded historical values so native HTML5 validation does not block saves", () => {
    const html = renderToStaticMarkup(
      React.createElement(DateInput, {
        value: "2023-05-14",
        dateConstraint: "operational",
        onChange: vi.fn(),
      })
    );
    expect(html).toContain('value="2023-05-14"');
    expect(html).toContain('min="2023-05-14"');

    const defaultHtml = renderToStaticMarkup(
      React.createElement(DateInput, {
        value: "2023-05-14",
        onChange: vi.fn(),
      })
    );
    expect(defaultHtml).not.toContain('min="');
    expect(defaultHtml).not.toContain('max="');
  });
});
