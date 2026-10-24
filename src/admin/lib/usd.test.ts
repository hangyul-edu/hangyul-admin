/**
 * Exact AI-cost amounts: parsed without floats, rounded once, for display.
 */
import { describe, expect, it } from "vitest";
import { formatUsd, parseUsd, subtractUsd } from "./usd";

describe("parseUsd", () => {
  it("reads the API's nine-place strings as exact nanodollars", () => {
    expect(parseUsd("0.002610000")).toBe(2_610_000n);
    expect(parseUsd("0.000000005")).toBe(5n);
    expect(parseUsd("123456789.123456789")).toBe(123_456_789_123_456_789n);
    expect(parseUsd("12.5")).toBe(12_500_000_000n);
    expect(parseUsd("-0.01")).toBe(-10_000_000n);
  });

  it("refuses anything that is not a plain decimal", () => {
    for (const bad of ["", "1e-9", "0.0000000001", "abc", "1,000.00"]) {
      expect(() => parseUsd(bad)).toThrow();
    }
  });

  it("adds many sub-cent amounts with no drift", () => {
    // 0.1 + 0.2 style float error never appears: 10,000 × $0.00261 is $26.10 exactly.
    let total = 0n;
    for (let i = 0; i < 10_000; i += 1) total += parseUsd("0.002610000");
    expect(total).toBe(parseUsd("26.1"));
    expect(formatUsd(total)).toBe("US$26.10");
  });
});

describe("formatUsd", () => {
  it("rounds to cents half up", () => {
    expect(formatUsd("0.004999999")).toBe("US$0.0050");
    expect(formatUsd("0.005000000")).toBe("US$0.01");
    expect(formatUsd("0.014999999")).toBe("US$0.01");
    expect(formatUsd("0.015000000")).toBe("US$0.02");
    expect(formatUsd("1234567.894999999")).toBe("US$1,234,567.89");
    expect(formatUsd("1234567.895000000")).toBe("US$1,234,567.90");
  });

  it("shows a sub-cent cost with four places instead of as free", () => {
    expect(formatUsd("0.002610000")).toBe("US$0.0026");
    expect(formatUsd("0.000465000")).toBe("US$0.0005");
    expect(formatUsd("0.000049999")).toBe("<US$0.0001");
    expect(formatUsd("0.000000005")).toBe("<US$0.0001");
  });

  it("reads zero as zero", () => {
    expect(formatUsd("0.000000000")).toBe("US$0.00");
  });

  it("rounds negative differences away from zero", () => {
    expect(formatUsd(subtractUsd("0.010000000", "0.025000000"))).toBe("-US$0.02");
    expect(formatUsd(subtractUsd("0.001", "0.003610000"))).toBe("-US$0.0026");
  });
});
