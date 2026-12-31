// アドレスの状態、「閉じた」、鍵なしの確認の判定だけを行う（通信しない）。
// もとになる設計：docs/features/反映とログイン.md（3章、5章）

/** 続けて何回そろえば決まるか（回）。 */
const REQUIRED_STREAK = 3;
/** 「閉じた」を調べる時に開く回数の上限（回）。 */
export const CLOSED_MAX_ATTEMPTS = 6;

/**
 * Cloudflareの2つの値から、今の状態を決める（3章の5の表）。
 * @param {unknown} subdomain { enabled: workers.dev が有効か, previews_enabled: 版ごとの別アドレスが有効か }
 * @returns {"open" | "closed" | "unexpected" | "unreadable"} 値がない、読めない時は unreadable。
 */
export function judgeAddressState(subdomain) {
  const enabled = subdomain?.enabled;
  const previews = subdomain?.previews_enabled;
  if (typeof enabled !== "boolean" || typeof previews !== "boolean") return "unreadable";
  if (previews) return "unexpected";
  return enabled ? "open" : "closed";
}

const isSuccessStatus = (status) => typeof status === "number" && status >= 200 && status < 300;

/**
 * 「閉じた」と言えるかを判定する。
 * @param {unknown} subdomain Cloudflareの返事。読めない時は null
 * @param {(number | null)[]} statuses 鍵なしで最初の画面を開いた返事の番号（1回目から順）。返事なしは null
 * @returns {{ done: boolean, closed: boolean, attempts: number }}
 *   done は、これ以上開かなくてよいか。attempts は、決まった時の回数。
 */
export function judgeClosed(subdomain, statuses) {
  if (judgeAddressState(subdomain) !== "closed") return { done: true, closed: false, attempts: 0 };
  let streak = 0;
  for (const [index, status] of statuses.slice(0, CLOSED_MAX_ATTEMPTS).entries()) {
    streak = isSuccessStatus(status) ? 0 : streak + 1;
    if (streak === REQUIRED_STREAK) return { done: true, closed: true, attempts: index + 1 };
  }
  return { done: statuses.length >= CLOSED_MAX_ATTEMPTS, closed: false, attempts: statuses.length };
}

/**
 * Cloudflareのログインの画面のアドレスの形かを調べる。
 * @param {unknown} address 全部がそろったアドレス。相対の書き方は認めない
 * @returns {boolean} 読めない時は false。
 */
export function isLoginScreenUrl(address) {
  if (typeof address !== "string" || !URL.canParse(address)) return false;
  const url = new URL(address);
  return (
    url.protocol === "https:" &&
    url.hostname.endsWith(".cloudflareaccess.com") &&
    url.pathname.startsWith("/cdn-cgi/access/login")
  );
}

/**
 * ログインの画面のアドレスから、チーム名を取り出す。伏せ字にする値として使う。
 * @param {string} address
 * @returns {string | null} Cloudflareのログインの画面の場所でなければ null。
 */
export function teamNameOf(address) {
  if (!URL.canParse(address)) return null;
  const [team, ...rest] = new URL(address).hostname.split(".");
  return rest.join(".") === "cloudflareaccess.com" ? team : null;
}

/**
 * 1つの返事が「ログインの画面へ送られた」かを調べる。
 * @param {{ status: number | null, location: string | null }} response 返事の番号と送り先。返事なしは null
 * @returns {boolean}
 */
export function isSentToLogin({ status, location }) {
  return status === 302 && isLoginScreenUrl(location);
}

/**
 * 鍵なしの確認の、ここまでの結果を判定する。
 * @param {{ status: number | null, location: string | null }[][]} rounds 回ごとの4つの返事（1回目から順）
 * @param {number} maxRounds 最大の回数（回）
 * @returns {"合格" | "見えてしまう" | "保護を確かめられない" | "つながらない" | null} まだ決まらない時は null。
 */
export function judgeNoKeyRounds(rounds, maxRounds) {
  let streak = 0;
  for (const round of rounds.slice(0, maxRounds)) {
    if (round.some((response) => isSuccessStatus(response.status))) return "見えてしまう";
    streak = round.length > 0 && round.every(isSentToLogin) ? streak + 1 : 0;
    if (streak === REQUIRED_STREAK) return "合格";
  }
  if (rounds.length < maxRounds) return null;
  const answered = rounds.some((round) => round.some((response) => response.status !== null));
  return answered ? "保護を確かめられない" : "つながらない";
}
