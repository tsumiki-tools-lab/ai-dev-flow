// 税込計算の、入力の判定と計算。画面には依存しない。
// 金額はすべて日本円の整数。税率は百分率（8 または 10）。
// もとになる設計：docs/features/税込計算.md

export type TaxRate = 8 | 10;

export type ParseResult =
  | { ok: true; amount: number }
  | { ok: false; message: string };

const MAX_AMOUNT_YEN = 100_000_000;

/** 入力欄の文字を金額（円）に変える。間違いがあれば、画面に出す文を返す。 */
export function parseAmount(text: string): ParseResult {
  if (text === "") {
    return { ok: false, message: "税抜金額を入力してください" };
  }
  if (!/^[0-9]+$/.test(text)) {
    return { ok: false, message: "0以上の整数を、半角数字だけで入力してください" };
  }
  const amountYen = Number(text);
  if (amountYen > MAX_AMOUNT_YEN) {
    return { ok: false, message: "1億円以下の金額を入力してください" };
  }
  return { ok: true, amount: amountYen };
}

/** 税込金額（円）。1円未満は切り捨て。小数の誤差を避けるため整数のまま計算する。 */
export function calcTaxIncluded(amountYen: number, ratePercent: TaxRate): number {
  const totalHundredthsYen = amountYen * (100 + ratePercent);
  return (totalHundredthsYen - (totalHundredthsYen % 100)) / 100;
}
