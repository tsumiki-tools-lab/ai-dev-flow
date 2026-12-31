// 自動実行の1つ1つの手順。判定の部品と通信の部品を、決めた順番でつなぐ。
// 入口は dev-ops.mjs。テストは、通信と道具を代わりの物にして、ここを直接呼ぶ。
// 出力する文は、全部ここで伏せ字にする。失敗は、理由を ::error:: の文で出して、1を返す。
// もとになる設計：docs/features/反映とログイン.md（3章、5章、6章、7章、12章）
import { appendFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { WORKER_NAME } from "./app-config.mjs";
import { readResult, RESULT, writeResult } from "./check-result.mjs";
import { runClosedCheck } from "./closed-check.mjs";
import { fetchSubdomain } from "./cloudflare-state.mjs";
import { judgeAddressState } from "./judge-address.mjs";
import { APP_URL_ERROR, isRegisteredAppUrl } from "./judge-app-url.mjs";
import { judgeConfig, readProjectConfig } from "./judge-config.mjs";
import { judgeDeployAllowed } from "./judge-deploy-allowed.mjs";
import { findVersionByTag, isShortVersion, versionTag } from "./judge-version.mjs";
import { runNoKeyCheck } from "./no-key-check.mjs";
import { redact } from "./redact.mjs";
import { runTool } from "./run-tool.mjs";

/** 閉じる命令の回数（回）、間隔（ミリ秒）、1回の上限（ミリ秒）。手順の上限1分に収める。 */
const CLOSE_ATTEMPTS = 3;
const CLOSE_INTERVAL_MS = 5_000;
const CLOSE_TIMEOUT_MS = 15_000;
/** 鍵なしの確認の最大の回数（回）。見本を開けた直後だけ長くする。 */
const NO_KEY_ROUNDS = 6;
const NO_KEY_ROUNDS_AFTER_PROBE = 18;

const CLOSE_ARGS = ["triggers", "deploy", "--config", "wrangler.closed.jsonc"];
const REQUEST_TIMEOUT_MS = 30_000;

function setOutput(context, name, value) {
  if (context.env.GITHUB_OUTPUT) appendFileSync(context.env.GITHUB_OUTPUT, `${name}=${value}\n`);
}

function requireAppUrl(context) {
  const url = context.env.DEV_APP_URL;
  if (!isRegisteredAppUrl(url)) throw new Error(APP_URL_ERROR);
  return url;
}

function getSubdomain(context) {
  return fetchSubdomain({
    accountId: context.env.CLOUDFLARE_ACCOUNT_ID,
    apiToken: context.env.CLOUDFLARE_API_TOKEN,
    workerName: WORKER_NAME,
    fetch: context.fetch,
  });
}

/** 道具を動かし、出力を伏せ字にして出す。失敗はエラー。 */
async function runAndReport(context, tool, args, failureMessage) {
  const { ok, output } = await context.run(tool, args);
  if (output) context.log(output);
  if (!ok) throw new Error(failureMessage);
}

async function fetchHeadSha(context) {
  const { GITHUB_API_URL = "https://api.github.com", GITHUB_REPOSITORY, GITHUB_TOKEN } = context.env;
  try {
    const response = await context.fetch(`${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}/git/ref/heads/main`, {
      headers: { accept: "application/vnd.github+json", authorization: `Bearer ${GITHUB_TOKEN}` },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    return response.ok ? ((await response.json()).object?.sha ?? null) : null;
  } catch {
    return null;
  }
}

async function close(context) {
  for (let attempt = 1; attempt <= CLOSE_ATTEMPTS; attempt += 1) {
    const { ok, output } = await context.run("wrangler", CLOSE_ARGS, { timeoutMs: CLOSE_TIMEOUT_MS });
    if (output) context.log(output);
    if (ok) {
      context.log("閉じる命令を出しました");
      return;
    }
    if (attempt < CLOSE_ATTEMPTS) await context.wait(CLOSE_INTERVAL_MS);
  }
  throw new Error("閉じる命令に失敗しました。開いているおそれがあります");
}

/** 開ける前の、中身を送る命令と戻す命令の守り。保護を確かめた直後でなければ、実行しない。 */
function requirePassedBeforeSend(context) {
  if (readResult(context.env) !== RESULT.PASSED_BEFORE_SEND) {
    throw new Error("中身を送る前の保護の確認が合格していないため、実行しません");
  }
}

const COMMANDS = {
  /** 反映してよいか（3章の1と2）。入力：VERIFIED、GITHUB_SHA、GITHUB_TOKEN。 */
  async "check-allowed"(context) {
    const { allowed, reason } = judgeDeployAllowed({
      verified: context.env.VERIFIED,
      runSha: context.env.GITHUB_SHA,
      headSha: await fetchHeadSha(context),
    });
    if (!allowed) throw new Error(reason);
    context.log(reason);
  },

  /** 設定の間違いと、アドレスの形（4章、5章）。出力：mode（open か closed）。 */
  async "check-settings"(context) {
    const config = context.readConfig();
    const problems = judgeConfig(config);
    if (problems.length > 0) throw new Error(problems.map((problem) => problem.message).join("\n"));
    requireAppUrl(context);
    const mode = config.app.workers_dev ? "open" : "closed";
    context.log(`設定の指定：${mode === "open" ? "開ける" : "閉じる"}`);
    setOutput(context, "mode", mode);
  },

  /** 「戻す」と「確認」の入力の点検。入力：VERSION（版の7桁）、DEV_APP_URL。 */
  async "check-operate-input"(context) {
    if (!isShortVersion(context.env.VERSION)) throw new Error("版は、0〜9とa〜fの7桁で入れてください");
    requireAppUrl(context);
  },

  /**
   * 今の状態の問い合わせ（3章の5の表）。引数は deploy、rollback、verify。
   * 出力：state（open か closed）。開いている画面に手を付ける前に、結果を「確認中」にする。
   */
  async "query-state"(context, [purpose]) {
    const state = judgeAddressState(await getSubdomain(context));
    if (state === "unreadable") throw new Error("Cloudflareの返事に、アドレスの状態がありません");
    if (state === "closed" && purpose !== "deploy") {
      throw new Error(purpose === "rollback" ? "閉じています。先に反映で開けてください" : "閉じています");
    }
    writeResult(context.env, RESULT.CHECKING);
    if (state === "unexpected") throw new Error("版ごとの別アドレスが有効だったため、閉じます");
    context.log(`今の状態：${state === "open" ? "開いている" : "閉じている"}`);
    setOutput(context, "state", state);
  },

  /** 閉じたまま、中身を見本に入れ替える。 */
  async "upload-probe"(context) {
    const args = ["deploy", "--config", "wrangler.probe.jsonc", "--tag", "probe"];
    await runAndReport(context, "wrangler", args, "見本への入れ替えに失敗しました");
  },

  /** アドレスを開ける（中身は送らない）。 */
  async "open-address"(context) {
    const args = ["triggers", "deploy", "--config", "wrangler.jsonc"];
    await runAndReport(context, "wrangler", args, "開ける命令に失敗しました");
  },

  /** 鍵なしの確認（5章）。引数は before-send（送る前）、probe（見本）、final（最後）。 */
  async "check-no-key"(context, [stage]) {
    const baseUrl = requireAppUrl(context);
    writeResult(context.env, RESULT.CHECKING);
    const { verdict, attempts, statuses } = await runNoKeyCheck({
      baseUrl,
      maxRounds: stage === "probe" ? NO_KEY_ROUNDS_AFTER_PROBE : NO_KEY_ROUNDS,
      wait: context.wait,
      fetch: context.fetch,
    });
    const passed = verdict === RESULT.PASSED;
    writeResult(context.env, passed && stage !== "final" ? RESULT.PASSED_BEFORE_SEND : verdict);
    const list = statuses.map((status) => status ?? "返事なし").join("、");
    context.log(`鍵なしの確認：${verdict}（${attempts}回目、返事の番号：${list}）`);
    if (!passed) throw new Error(`鍵なしの確認が合格しませんでした：${verdict}`);
  },

  /** 中身の反映。引数は open（開ける指定）か closed（閉じる指定）。入力：GITHUB_SHA。 */
  async "deploy-content"(context, [mode]) {
    if (mode === "closed") writeResult(context.env, RESULT.CHECKING);
    else requirePassedBeforeSend(context);
    const tag = versionTag((context.env.GITHUB_SHA ?? "").slice(0, 7));
    // 別の設定ファイル（wrangler.json など）が足されても、点検した物が使われるように指定する
    const args = ["deploy", "--config", "wrangler.jsonc", "--tag", tag, "--message", tag];
    await runAndReport(context, "opennextjs-cloudflare", args, "中身の反映に失敗しました");
  },

  /**
   * 戻す版を探す（7章の2）。入力：VERSION。出力：version_id。
   * 一覧には版を作った人のメールが入るので、失敗の時も出さない。
   */
  async "find-version"(context) {
    const version = context.env.VERSION;
    if (!isShortVersion(version)) throw new Error("版は、0〜9とa〜fの7桁で入れてください");
    const args = ["versions", "list", "--json", "--config", "wrangler.jsonc"];
    const { ok, stdout } = await context.run("wrangler", args);
    if (!ok) throw new Error("版の一覧を取れませんでした");
    let list;
    try {
      list = JSON.parse(stdout.slice(stdout.search(/^\[/m)));
    } catch {
      throw new Error("版の一覧を読めませんでした");
    }
    const id = findVersionByTag(list, version);
    if (!id) throw new Error(`最近の10件に、版 ${version} がありません。何も変えていません`);
    context.log(`版 ${version} が見つかりました`);
    setOutput(context, "version_id", id);
  },

  /** 前の版に戻す。入力：VERSION_ID。道具の出力は記録に出さない。 */
  async rollback(context) {
    requirePassedBeforeSend(context);
    const id = context.env.VERSION_ID;
    if (!id) throw new Error("戻す版がわかりません");
    const { ok } = await context.run("wrangler", ["rollback", id, "--yes", "--config", "wrangler.jsonc"]);
    if (!ok) throw new Error("前の版に戻すのに失敗しました");
    context.log("前の版に戻しました");
  },

  /** 閉じる（閉じる用の設定。登録したアドレスは使わない）。 */
  close,

  /** 「閉じる」の指定の反映で、中身を送る前に閉じる。 */
  async "close-before-send"(context) {
    writeResult(context.env, RESULT.CHECKING);
    await close(context);
  },

  /** 閉じたことを確かめる。アドレスの形は、閉じる命令の後のここで調べる。 */
  async "verify-closed"(context) {
    const baseUrl = context.env.DEV_APP_URL;
    const { closed, reason } = isRegisteredAppUrl(baseUrl)
      ? await runClosedCheck({
          baseUrl,
          getSubdomain: () => getSubdomain(context),
          wait: context.wait,
          fetch: context.fetch,
        })
      : { closed: false, reason: APP_URL_ERROR };
    writeResult(context.env, closed ? RESULT.CLOSED : RESULT.NOT_CLOSED);
    if (!closed) throw new Error(`閉じたと確かめられない（${reason}）`);
    context.log(`閉じた（${reason}）`);
  },

  /** 鍵ありの確認（5章）。入力：VERSION（なければ GITHUB_SHA の先頭7桁）、確認用の鍵。 */
  async "check-screen"(context) {
    const baseUrl = requireAppUrl(context);
    const version = context.env.VERSION || (context.env.GITHUB_SHA ?? "").slice(0, 7);
    const { ok, reason } = await context.checkScreen({
      baseUrl,
      clientId: context.env.CF_ACCESS_CLIENT_ID,
      clientSecret: context.env.CF_ACCESS_CLIENT_SECRET,
      version,
    });
    if (!ok) throw new Error(`鍵ありの確認が合格しませんでした：${reason}`);
    context.log("鍵ありの確認：合格");
  },
};

async function checkScreenWithBrowser(input) {
  // ブラウザの部品は、使う手順でだけ読み込む
  const { checkScreen } = await import("./keyed-browser.mjs");
  return checkScreen(input);
}

/**
 * 手順を1つ動かす。
 * @param {string} name 手順の名前（COMMANDS の名前）
 * @param {string[]} args 手順の引数
 * @param {object} deps
 * @param {Record<string, string | undefined>} deps.env この手順の環境変数
 * @param {(line: string) => void} [deps.log] 出力先。渡る前に伏せ字にする
 * @param {(tool: string, args: string[], options?: { timeoutMs?: number }) => Promise<{ ok: boolean, output: string, stdout?: string }>} [deps.run]
 * @param {typeof fetch} [deps.fetch]
 * @param {(ms: number) => Promise<unknown>} [deps.wait]
 * @param {() => ReturnType<typeof readProjectConfig>} [deps.readConfig]
 * @param {(input: object) => Promise<{ ok: boolean, reason: string }>} [deps.checkScreen]
 * @returns {Promise<number>} 成功は0、失敗は1。
 */
export async function runCommand(name, args, deps) {
  const { env, log = console.log } = deps;
  const secrets = [
    env.CLOUDFLARE_API_TOKEN,
    env.CLOUDFLARE_ACCOUNT_ID,
    env.DEV_APP_URL,
    env.CF_ACCESS_CLIENT_ID,
    env.CF_ACCESS_CLIENT_SECRET,
    env.GITHUB_TOKEN,
  ];
  const context = {
    env,
    log: (text) => log(redact(text, secrets)),
    run: deps.run ?? ((tool, toolArgs, options) => runTool(tool, toolArgs, { env, ...options })),
    fetch: deps.fetch ?? globalThis.fetch,
    wait: deps.wait ?? sleep,
    readConfig: deps.readConfig ?? (() => readProjectConfig(process.cwd())),
    checkScreen: deps.checkScreen ?? checkScreenWithBrowser,
  };
  try {
    if (!Object.hasOwn(COMMANDS, name)) throw new Error("知らない手順です");
    await COMMANDS[name](context, args);
    return 0;
  } catch (error) {
    // 改行があると ::error:: の印が最初の行にしか付かないので、1行ずつ付ける
    for (const line of String(error?.message ?? error).split("\n")) context.log(`::error::${line}`);
    return 1;
  }
}
