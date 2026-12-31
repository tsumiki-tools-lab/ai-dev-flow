"use client";

// 税込計算の画面。入力を受け取り、結果かエラーの文を出す。計算と判定は lib/tax.ts が行う。
// もとになる設計：docs/features/税込計算.md

import { useState, useSyncExternalStore, type FormEvent } from "react";
import { calcTaxIncluded, parseAmount, type TaxRate } from "../lib/tax";

const subscribeNothing = () => () => {};

export default function TaxCalculator() {
  // 画面の準備が終わる前の入力は取りこぼすので、それまでは操作できないようにする
  const isReady = useSyncExternalStore(subscribeNothing, () => true, () => false);
  const [amountText, setAmountText] = useState("");
  const [ratePercent, setRatePercent] = useState<TaxRate>(10);
  const [totalYen, setTotalYen] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  function clearOutput() {
    setTotalYen(null);
    setErrorMessage(null);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = parseAmount(amountText);
    if (parsed.ok) {
      setTotalYen(calcTaxIncluded(parsed.amount, ratePercent));
      setErrorMessage(null);
    } else {
      setTotalYen(null);
      setErrorMessage(parsed.message);
    }
  }

  return (
    <>
      <form onSubmit={handleSubmit}>
        <fieldset disabled={!isReady}>
          <label>
            税抜金額（円）
            <input
              type="text"
              inputMode="numeric"
              autoComplete="off"
              value={amountText}
              onChange={(event) => {
                setAmountText(event.target.value);
                clearOutput();
              }}
            />
          </label>
          <label>
            税率
            <select
              autoComplete="off"
              value={ratePercent}
              onChange={(event) => {
                setRatePercent(Number(event.target.value) as TaxRate);
                clearOutput();
              }}
            >
              <option value={10}>10%</option>
              <option value={8}>8%</option>
            </select>
          </label>
          <button type="submit">計算する</button>
        </fieldset>
      </form>
      <p role="status">
        {totalYen !== null && `税込金額：${totalYen.toLocaleString("ja-JP")}円`}
      </p>
      {errorMessage !== null && <p role="alert">{errorMessage}</p>}
    </>
  );
}
