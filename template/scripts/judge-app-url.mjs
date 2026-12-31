// 登録したアドレス（DEV_APP_URL）の形の判定だけを行う（通信しない）。
// もとになる設計：docs/features/反映とログイン.md（5章「始める前」）
import { WORKER_NAME } from "./app-config.mjs";

// $ は m を付けないと文字の一番最後だけに合うので、後ろの改行も認めない
const APP_URL_PATTERN = new RegExp(`^https://${WORKER_NAME}\\.[a-z0-9-]+\\.workers\\.dev$`);

/** 形が違う時に出す文。値は出さない。 */
export const APP_URL_ERROR = "アドレスの登録が違います";

/**
 * @param {unknown} value 登録したアドレス
 * @returns {boolean} 決めた形の時だけ true。エラーは投げない。
 */
export function isRegisteredAppUrl(value) {
  return typeof value === "string" && APP_URL_PATTERN.test(value);
}
