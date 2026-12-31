import { describe, expect, test } from "vitest";
import { calcTaxIncluded, parseAmount } from "../../src/lib/tax";

const EMPTY = "税抜金額を入力してください";
const TOO_LARGE = "1億円以下の金額を入力してください";
const NOT_DIGITS = "0以上の整数を、半角数字だけで入力してください";

describe("calcTaxIncluded（円、1円未満は切り捨て）", () => {
  test.each([
    [1000, 10, 1100],
    [99, 8, 106],
    [0, 10, 0],
    [100_000_000, 10, 110_000_000],
    [100_000_000, 8, 108_000_000],
    [1, 10, 1],
    [9, 10, 9],
    [10, 10, 11],
  ] as const)("%i円・税率%i は %i円", (amountYen, ratePercent, expectedYen) => {
    expect(calcTaxIncluded(amountYen, ratePercent)).toBe(expectedYen);
  });
});

describe("parseAmount", () => {
  test.each([
    ["0", 0],
    ["1", 1],
    ["100000000", 100_000_000],
    ["007", 7],
  ])("正しい入力 %j は %i円", (text, amountYen) => {
    expect(parseAmount(text)).toEqual({ ok: true, amount: amountYen });
  });

  test.each([
    ["", EMPTY],
    ["100000001", TOO_LARGE],
    ["-1", NOT_DIGITS],
    ["1.5", NOT_DIGITS],
    ["abc", NOT_DIGITS],
    ["1,000", NOT_DIGITS],
    ["１０００", NOT_DIGITS],
    [" 100", NOT_DIGITS],
    ["   ", NOT_DIGITS],
  ])("間違った入力 %j は出す文まで一致する", (text, message) => {
    expect(parseAmount(text)).toEqual({ ok: false, message });
  });
});
