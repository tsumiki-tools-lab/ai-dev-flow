// 担当（app-tester）が、守られた画面で試す時の入口。3つの使い方がある（10章）。
// 入力は、担当用の鍵のファイル（access.env）の場所。ファイルは開かず、中身も表示せず、この部品が読む。
// 失敗は、鍵の値、アドレス、メールアドレス、チーム名を伏せ字にした文のエラーにする。
// もとになる設計：docs/features/反映とログイン.md（5章、10章、12章「app-testerが使う入口」）
//
// 使い方の例（値は書かない。リポジトリの一番上のフォルダに置いた .mjs から呼ぶ）
//   import { openWithKey, openLoginScreen, openOne } from "./scripts/tester-entry.mjs";
//   const envPath = "<access.env の場所>";
//   await openWithKey(envPath, async (page) => { await page.reload(); });   // 最初の画面は、部品が開いて渡す
//   await openLoginScreen(envPath, async (page) => { /* ログインの画面で操作する */ });
//   const { status, sentToLogin } = await openOne(envPath, "/");
import { readFileSync } from "node:fs";
import { chromium } from "@playwright/test";
import { isLoginScreenUrl, isSentToLogin, teamNameOf } from "./judge-address.mjs";
import { APP_URL_ERROR, isRegisteredAppUrl } from "./judge-app-url.mjs";
import { withKeyedPage } from "./keyed-browser.mjs";
import { openWithoutKey } from "./no-key-check.mjs";
import { redact } from "./redact.mjs";

const VISIBLE_MESSAGE = "見えてしまう：ログインの画面へ送られずに、200番台が返りました。すぐ統括者に知らせてください";

/**
 * access.env を読む。
 * @param {string} path ファイルの場所
 * @param {{ withKeys: boolean }} options 鍵なしの使い方では false。アドレスの行だけを取り出す
 * @returns {{ baseUrl: string, clientId?: string, clientSecret?: string }}
 *   読めない、行がない時は、値を含まない文のエラーを投げる。
 */
export function readAccessEnv(path, { withKeys }) {
  let text;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    throw new Error("access.env を読めません。場所を確かめてください");
  }
  // メモ帳は、先頭の印（BOM）と、2文字の改行を付けることがある
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  const value = (name) => {
    const found = lines.find((line) => line.startsWith(`${name}=`))?.slice(name.length + 1);
    if (!found) throw new Error(`access.env に ${name} がありません`);
    return found;
  };
  const target = { baseUrl: value("DEV_APP_URL") };
  if (!withKeys) return target;
  return { ...target, clientId: value("CF_ACCESS_CLIENT_ID"), clientSecret: value("CF_ACCESS_CLIENT_SECRET") };
}

/**
 * access.env を読み、始める前にアドレスの形を調べる。
 * @param {string} path
 * @param {{ withKeys: boolean }} options
 * @returns {ReturnType<typeof readAccessEnv>} 形が違う時は、値を含まない文のエラーを投げる。
 */
export function loadTarget(path, options) {
  const target = readAccessEnv(path, options);
  if (!isRegisteredAppUrl(target.baseUrl)) throw new Error(APP_URL_ERROR);
  return target;
}

/** 中で起きた失敗を受け取り、伏せ字にしてから投げ直す。元のエラーは持ち越さない。 */
async function masked(target, action) {
  // 途中で分かった、伏せる値（チーム名）を足す
  const found = [];
  try {
    return await action(found);
  } catch (error) {
    const secrets = [target.baseUrl, target.clientId, target.clientSecret, ...found];
    throw new Error(redact(String(error?.message ?? error), secrets));
  }
}

/**
 * 鍵ありで開く（内側）。アドレスの形は調べない。テストと、下の入口が使う。
 * @template T
 * @param {{ baseUrl: string, clientId: string, clientSecret: string }} target
 * @param {(page: import("@playwright/test").Page, baseUrl: string) => Promise<T>} operate
 *   最初の画面を開いた後の page を受け取る
 * @returns {Promise<T>}
 */
export function openWithKeyAt(target, operate) {
  return masked(target, () =>
    withKeyedPage(target, async (page) => {
      await page.goto(`${target.baseUrl}/`);
      return operate(page, target.baseUrl);
    }),
  );
}

/**
 * 鍵なしで、ログインの画面まで進む（内側）。アドレスの形は調べない。
 * @template T
 * @param {{ baseUrl: string }} target
 * @param {(page: import("@playwright/test").Page) => Promise<T>} operate ログインの画面の page を受け取る
 * @param {{ isLogin?: (address: string) => boolean }} [options] ログインの画面の見分け方（テストで差し替える）
 * @returns {Promise<T>} ログインの画面に着かなければ、渡さずにエラー。200番台なら「見えてしまう」。
 */
export function openLoginScreenAt(target, operate, { isLogin = isLoginScreenUrl } = {}) {
  return masked(target, async (found) => {
    const browser = await chromium.launch();
    try {
      const page = await (await browser.newContext()).newPage();
      const response = await page.goto(`${target.baseUrl}/`);
      found.push(teamNameOf(page.url()));
      if (!isLogin(page.url())) {
        const status = response?.status() ?? 0;
        if (status >= 200 && status < 300) throw new Error(VISIBLE_MESSAGE);
        throw new Error(`ログインの画面へ送られませんでした（返事の番号 ${status}）`);
      }
      return await operate(page);
    } finally {
      await browser.close();
    }
  });
}

/**
 * 鍵なしで、1つだけ開く（内側）。アドレスの形は調べない。
 * @param {{ baseUrl: string }} target
 * @param {string} place 「/」1つで始まる場所
 * @returns {Promise<{ status: number | null, sentToLogin: boolean }>} 中身と送り先は返さない。
 *   場所の書き方が違えば、通信せずにエラー。ログインへ送られずに200番台なら「見えてしまう」のエラー。
 */
export function openOneAt(target, place) {
  return masked(target, async () => {
    // 空白や「\」は、アドレスを組み立てる時に別の意味になるので認めない
    const looksLocal = typeof place === "string" && /^\/(?!\/)[^\\\s\u0000-\u001f]*$/.test(place);
    if (!looksLocal || new URL(place, target.baseUrl).origin !== new URL(target.baseUrl).origin) {
      throw new Error("渡せるのは、/ 1つで始まる場所だけです");
    }
    const response = await openWithoutKey(new URL(place, target.baseUrl).href);
    const sentToLogin = isSentToLogin(response);
    if (!sentToLogin && response.status >= 200 && response.status < 300) throw new Error(VISIBLE_MESSAGE);
    return { status: response.status, sentToLogin };
  });
}

/**
 * 使い方1：鍵ありで開き、そのまま操作を続ける。
 * @template T
 * @param {string} envPath access.env の場所
 * @param {(page: import("@playwright/test").Page, baseUrl: string) => Promise<T>} operate
 *   画面に書き出す時は、baseUrl や画面のアドレスを出さない
 * @returns {Promise<T>} 失敗は、伏せ字にした文のエラー。
 */
export async function openWithKey(envPath, operate) {
  return openWithKeyAt(loadTarget(envPath, { withKeys: true }), operate);
}

/**
 * 使い方2：鍵なしで、ログインの画面まで進み、操作を続ける。
 * @template T
 * @param {string} envPath
 * @param {(page: import("@playwright/test").Page) => Promise<T>} operate
 * @returns {Promise<T>} 失敗は、伏せ字にした文のエラー。
 */
export async function openLoginScreen(envPath, operate) {
  return openLoginScreenAt(loadTarget(envPath, { withKeys: false }), operate);
}

/**
 * 使い方3：鍵なしで、1つだけ開く。
 * @param {string} envPath
 * @param {string} place 「/」1つで始まる場所
 * @returns {Promise<{ status: number | null, sentToLogin: boolean }>} 失敗は、伏せ字にした文のエラー。
 */
export async function openOne(envPath, place) {
  return openOneAt(loadTarget(envPath, { withKeys: false }), place);
}
