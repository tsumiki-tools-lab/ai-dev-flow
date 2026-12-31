// 鍵付きで画面を開く部品と、鍵ありの確認。
// アプリと同じアドレスへの通信の全部に、確認用の鍵を付ける。ほかのアドレスへの通信は止める。
// 転送は自動で追わない（付けた鍵が、転送先にも送られるため）。通信はいったん受け取り、Node.js で送って、返事だけを渡す。
// 操作記録、動画、HTMLの報告書は作らない。
// もとになる設計：docs/features/反映とログイン.md（5章「鍵ありの確認」、10章、12章「鍵付きで開く部品」）
import { setTimeout as sleep } from "node:timers/promises";
import { chromium } from "@playwright/test";
import { SCREEN_HEADING, SCREEN_START_BUTTON } from "./app-config.mjs";

const REQUEST_TIMEOUT_MS = 30_000;
const REDIRECT_MESSAGE = "転送（300番台）が返ったため、止めました";
// 送らない項目。条件つきの項目は、304（300番台）の返事を避けるために外す
const DROPPED_REQUEST_HEADERS = new Set([
  "host", "connection", "content-length", "accept-encoding", "if-none-match", "if-modified-since",
]);
// Node.js が中身を展開して受け取るので、外してから渡す
const DROPPED_RESPONSE_HEADERS = new Set(["content-encoding", "content-length", "transfer-encoding", "set-cookie"]);

/** 鍵ありの確認の不合格の理由。値を含まない文だけを入れる。 */
class ScreenError extends Error {}

/** 1つの通信に鍵を付けて送り、返事をブラウザに渡す。転送の返事なら false。 */
async function relay(route, keys) {
  const request = route.request();
  const headers = Object.fromEntries(
    Object.entries(await request.allHeaders()).filter(
      ([name]) => !name.startsWith(":") && !DROPPED_REQUEST_HEADERS.has(name),
    ),
  );
  headers["cf-access-client-id"] = keys.clientId;
  headers["cf-access-client-secret"] = keys.clientSecret;
  const response = await fetch(request.url(), {
    method: request.method(),
    headers,
    body: request.postDataBuffer() ?? undefined,
    redirect: "manual",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (response.status >= 300 && response.status < 400) {
    await response.body?.cancel().catch(() => {});
    await route.abort();
    return false;
  }
  const passed = Object.fromEntries([...response.headers].filter(([name]) => !DROPPED_RESPONSE_HEADERS.has(name)));
  const cookies = response.headers.getSetCookie();
  if (cookies.length > 0) passed["set-cookie"] = cookies.join("\n");
  await route.fulfill({ status: response.status, headers: passed, body: Buffer.from(await response.arrayBuffer()) });
  return true;
}

/**
 * 記録のない新しいブラウザを開き、鍵を付けるようにした画面（Playwright の page）を、操作の関数に渡す。
 * 関数が終わったら、ブラウザを閉じる。
 * @template T
 * @param {{ baseUrl: string, clientId: string, clientSecret: string }} target
 *   アドレスの形の確かめは、呼ぶ側の入口で行う
 * @param {(page: import("@playwright/test").Page) => Promise<T>} operate
 * @returns {Promise<T>} 途中で300番台が返った時と、操作が失敗した時は、エラーを投げる。
 *   エラーの文はアドレスを含むことがあるので、呼ぶ側が伏せ字にする。
 */
export async function withKeyedPage({ baseUrl, clientId, clientSecret }, operate) {
  const appOrigin = new URL(baseUrl).origin;
  const browser = await chromium.launch();
  let redirected = false;
  try {
    const context = await browser.newContext({ serviceWorkers: "block" });
    await context.routeWebSocket(/.*/, (socket) => socket.close());
    await context.route("**/*", async (route) => {
      try {
        if (new URL(route.request().url()).origin !== appOrigin) await route.abort();
        else if (!(await relay(route, { clientId, clientSecret }))) redirected = true;
      } catch {
        await route.abort().catch(() => {});
      }
    });
    const page = await context.newPage();
    let result;
    try {
      result = await operate(page);
    } catch (error) {
      throw redirected ? new ScreenError(REDIRECT_MESSAGE) : error;
    }
    if (redirected) throw new ScreenError(REDIRECT_MESSAGE);
    return result;
  } finally {
    await browser.close();
  }
}

/** 1回分の確認。合わなければ ScreenError を投げる。 */
async function checkOnce(page, { baseUrl, version, timeoutMs }) {
  const deadline = Date.now() + timeoutMs;
  const remaining = () => Math.max(1, deadline - Date.now());
  const response = await page.goto(`${baseUrl}/`, { timeout: remaining() });
  if (response?.status() !== 200) {
    throw new ScreenError(`返事の番号が200ではありません（${response?.status()}）`);
  }
  await page.getByRole("heading", { name: SCREEN_HEADING, exact: true }).waitFor({ timeout: remaining() });
  await page.getByRole("button", { name: SCREEN_START_BUTTON, exact: true }).waitFor({ timeout: remaining() });
  const text = await page.getByText(/版：/).first().textContent({ timeout: remaining() });
  const shown = /版：([0-9a-f]{7}(?![0-9a-f])|不明)/.exec(text ?? "")?.[1];
  if (shown !== version) {
    throw new ScreenError(`版が違います（画面：${shown ?? "読めない"}、今回：${version}）`);
  }
}

/**
 * 鍵ありの確認（5章）。行き渡るまで少しかかるので、間をあけて何回か試す。
 * @param {object} input
 * @param {string} input.baseUrl
 * @param {string} input.clientId 確認用の鍵の番号
 * @param {string} input.clientSecret 確認用の鍵の中身
 * @param {string} input.version 画面にあるはずの版の7桁
 * @param {number} [input.attempts] 回数（回）
 * @param {number} [input.intervalMs] 間の待ち時間（ミリ秒）
 * @param {number} [input.timeoutMs] 1回の上限（ミリ秒）
 * @returns {Promise<{ ok: boolean, reason: string }>} エラーは投げない。reason に鍵とアドレスは入れない。
 */
export async function checkScreen({ attempts = 6, intervalMs = 10_000, timeoutMs = 30_000, ...input }) {
  let reason = "";
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      await withKeyedPage(input, (page) => checkOnce(page, { ...input, timeoutMs }));
      return { ok: true, reason };
    } catch (error) {
      // ブラウザの失敗の文にはアドレスが入ることがあるので、出さない
      reason = error instanceof ScreenError ? error.message : "画面がそろいませんでした（開けない、見出しやボタンがない）";
    }
    if (attempt < attempts) await sleep(intervalMs);
  }
  return { ok: false, reason };
}
