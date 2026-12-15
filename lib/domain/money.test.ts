import { describe, expect, it } from "vitest";
import { deductedBreakMinutes, linePence, payableMinutes, resolvePayRate, vatPence } from "./money";

describe("break deduction", () => {
  it("uses the longer of the recorded break and the scheduled break", () => {
    expect(deductedBreakMinutes(0, 30)).toBe(30);
    expect(deductedBreakMinutes(45, 30)).toBe(45);
  });

  it("never pays the break", () => {
    expect(payableMinutes(480, deductedBreakMinutes(0, 30))).toBe(450);
    expect(payableMinutes(20, 30)).toBe(0);
  });
});

describe("sterling rounding", () => {
  it("prices a 7.5 hour shift at £12.50 as £93.75", () => {
    expect(linePence(450, 12.5)).toBe(9375);
  });

  it("rounds a partial minute to the nearest penny", () => {
    expect(linePence(1, 10)).toBe(17);
  });

  it("adds VAT at 20 percent", () => {
    expect(vatPence(9375, 20)).toBe(1875);
    expect(vatPence(1000, 5)).toBe(50);
  });
});

describe("pay rates", () => {
  it("prefers the worker's role rate over the booking default", () => {
    expect(resolvePayRate(14, 12.5)).toBe(14);
  });

  it("falls back to the booking rate when the worker has no role rate", () => {
    expect(resolvePayRate(null, 12.5)).toBe(12.5);
  });
});
