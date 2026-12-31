// 鍵なしの確認：鍵を付けずに開き、ログインの画面へ送られることを確かめる（通信する部品）。
// 判定は judge-address.mjs。送り先のアドレスは、どこにも出さない。
// もとになる設計：docs/features/反映とログイン.md（5章、12章「鍵なしの確認」）
import { setTimeout as sleep } from "node:timers/promises";
import { judgeNoKeyRounds } from "./judge-address.mjs";

export const USER_AGENT = "dev-deploy-check/1.0";
/** 1回に開く場所。存在しない物を使う。いつも同じ名前。 */
export const CHECK_PATHS = ["/", "/no-such-page", "/_next/static/no-such.js", "/_next/static/no-such.css"];

/**
 * 鍵なしで1つ開く。転送は追わない。
 * @param {string} url
 * @param {{ timeoutMs?: number, fetch?: typeof fetch }} [options] timeoutMs は1つの返事を待つ時間（ミリ秒）
 * @returns {Promise<{ status: number | null, location: string | null }>} 返事がなければ、両方 null。エラーは投げない。
 */
export async function openWithoutKey(url, { timeoutMs = 10_000, fetch = globalThis.fetch } = {}) {
  try {
    const response = await fetch(url, {
      redirect: "manual",
      headers: { "user-agent": USER_AGENT },
      signal: AbortSignal.timeout(timeoutMs),
    });
    await response.body?.cancel().catch(() => {});
    return { status: response.status, location: response.headers.get("location") };
  } catch {
    return { status: null, location: null };
  }
}

/**
 * 4つを同時に開くのを1回として、判定が決まるまで繰り返す。
 * @param {object} input
 * @param {string} input.baseUrl 後ろに / がないアドレス。形の確かめは、呼ぶ側の入口で行う
 * @param {number} [input.maxRounds] 最大の回数（回）
 * @param {number} [input.intervalMs] 回の間の待ち時間（ミリ秒）
 * @param {number} [input.timeoutMs] 1つの返事を待つ時間（ミリ秒）
 * @param {(ms: number) => Promise<unknown>} [input.wait]
 * @param {typeof fetch} [input.fetch]
 * @returns {Promise<{ verdict: string, attempts: number, statuses: (number | null)[] }>}
 *   verdict は「合格」「見えてしまう」「保護を確かめられない」「つながらない」。statuses は最後の回の返事の番号。
 */
export async function runNoKeyCheck({ baseUrl, maxRounds = 6, intervalMs = 10_000, timeoutMs, wait = sleep, fetch }) {
  const rounds = [];
  for (;;) {
    const round = await Promise.all(
      CHECK_PATHS.map((path) => openWithoutKey(`${baseUrl}${path}`, { timeoutMs, fetch })),
    );
    rounds.push(round);
    const verdict = judgeNoKeyRounds(rounds, maxRounds);
    if (verdict) {
      return { verdict, attempts: rounds.length, statuses: round.map((response) => response.status) };
    }
    await wait(intervalMs);
  }
}
