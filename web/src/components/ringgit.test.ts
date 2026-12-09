import { describe, expect, it } from "vitest";

import { type ExchangeRate, rateFor, rateTitle, ringgitText, toRinggit, wantsRates } from "./ringgit";

const rate = (currency: string, unit: number, value: string, date = "2026-12-09"): [string, ExchangeRate] =>
  [currency, { currency, unit, rate: value, date, fetchedAt: "2026-12-09T04:20:00Z" }];
const rates = new Map([rate("INR", 1, "0.0503"), rate("JPY", 100, "2.95"), rate("SGD", 1, "3.3"), rate("IDR", 100, "0.0281")]);

describe("about how much in ringgit", () => {
  it("converts with the rate per unit, rounded to the ringgit", () => {
    expect(toRinggit("316667", "INR", rates)).toBe(15928); // 316,667 × 0.0503 = 15,928.35
    expect(toRinggit("316,667.00", "inr", rates), "as typed, any case").toBe(15928);
    expect(toRinggit("500000", "JPY", rates), "yen are quoted per 100").toBe(14750);
    expect(toRinggit("15000000", "IDR", rates), "rupiah per 100").toBe(4215);
    expect(toRinggit("4800", " SGD ", rates)).toBe(15840);
  });

  it("shows nothing for ringgit, a currency with no rate, or no figure", () => {
    expect(toRinggit("8000", "MYR", new Map([rate("MYR", 1, "1")]))).toBeNull();
    expect(toRinggit("8000", "AED", rates), "Bank Negara does not quote it: no guess").toBeNull();
    expect(toRinggit("", "INR", rates)).toBeNull();
    expect(toRinggit("about 9k", "INR", rates)).toBeNull();
    expect(toRinggit("0", "INR", rates)).toBeNull();
    expect(toRinggit("9000", "INR", new Map())).toBeNull();
    expect(ringgitText("8000", null, "MYR", rates)).toBeNull();
    expect(rateFor("MYR", rates)).toBeNull();
  });

  it("writes a figure, or a range", () => {
    expect(ringgitText("4800", null, "SGD", rates)).toBe("≈ RM 15,840");
    expect(ringgitText("3636.36", "4393.94", "SGD", rates)).toBe("≈ RM 12,000 – 14,500");
    expect(ringgitText("4800", "", "SGD", rates), "no highest: the one figure").toBe("≈ RM 15,840");
    expect(ringgitText("4800", "4800.1", "SGD", rates), "both round the same: one figure").toBe("≈ RM 15,840");
    expect(ringgitText("", "5000", "SGD", rates), "no lowest: nothing").toBeNull();
  });

  it("says the rate and its day", () => {
    expect(rateTitle(rates.get("INR") as ExchangeRate)).toBe("BNM rate 9 Dec 2026: 1 INR = RM 0.0503");
    expect(rateTitle(rates.get("JPY") as ExchangeRate)).toBe("BNM rate 9 Dec 2026: 100 JPY = RM 2.95");
  });

  it("asks for rates only for a currency other than ringgit", () => {
    expect(wantsRates("MYR", "myr", "", null, undefined)).toBe(false);
    expect(wantsRates("MYR", "INR")).toBe(true);
  });
});
