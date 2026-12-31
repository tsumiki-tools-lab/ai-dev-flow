// 「閉じたこと」を確かめる：Cloudflareへの問い合わせと、鍵なしで最初の画面を開く（通信する部品）。
// もとになる設計：docs/features/反映とログイン.md（3章「閉じたことの確かめ方」）
import { setTimeout as sleep } from "node:timers/promises";
import { judgeAddressState, judgeClosed } from "./judge-address.mjs";
import { openWithoutKey } from "./no-key-check.mjs";

/**
 * @param {object} input
 * @param {string} input.baseUrl 後ろに / がないアドレス。形の確かめは、呼ぶ側の入口で行う
 * @param {() => Promise<unknown>} input.getSubdomain Cloudflareの返事を返す。失敗はエラー
 * @param {number} [input.intervalMs] 開く間の待ち時間（ミリ秒）
 * @param {number} [input.timeoutMs] 1つの返事を待つ時間（ミリ秒）
 * @param {(ms: number) => Promise<unknown>} [input.wait]
 * @param {typeof fetch} [input.fetch]
 * @returns {Promise<{ closed: boolean, reason: string }>} 確かめられない時は closed が false。エラーは投げない。
 */
export async function runClosedCheck({ baseUrl, getSubdomain, intervalMs = 10_000, timeoutMs, wait = sleep, fetch }) {
  let subdomain;
  try {
    subdomain = await getSubdomain();
  } catch (error) {
    return { closed: false, reason: error.message };
  }
  if (judgeAddressState(subdomain) !== "closed") {
    return { closed: false, reason: "アドレスか、版ごとの別アドレスが「無効」と返りません" };
  }
  const statuses = [];
  for (;;) {
    statuses.push((await openWithoutKey(`${baseUrl}/`, { timeoutMs, fetch })).status);
    const { done, closed } = judgeClosed(subdomain, statuses);
    if (done) {
      const list = statuses.map((status) => status ?? "返事なし").join("、");
      return { closed, reason: `返事の番号：${list}` };
    }
    await wait(intervalMs);
  }
}
