// 自動テスト3、4、9、13、17：反映後の確認の部品を、ブラウザと本物のアプリで確かめる。
// 相手は、この機械の中（localhost）のアプリと、テストの中だけで動く練習用の応答役。インターネットには出ない。
// 鍵とアドレスは、全部、架空の物。もとになる設計：docs/features/反映とログイン.md（5章、10章、11章）
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { readResult } from "../../scripts/check-result.mjs";
import { checkScreen } from "../../scripts/keyed-browser.mjs";
import { runNoKeyCheck } from "../../scripts/no-key-check.mjs";
import { runCommand } from "../../scripts/steps.mjs";
import {
  loadTarget,
  openLoginScreenAt,
  openOneAt,
  openWithKeyAt,
  readAccessEnv,
} from "../../scripts/tester-entry.mjs";
import { loadWorkflow, runShell } from "../unit/helpers/workflow";

const CLIENT_ID = "fake-client-id.access";
const CLIENT_SECRET = "fake-client-secret-9999";
const HEAD = execFileSync("git", ["rev-parse", "--short=7", "HEAD"], { encoding: "utf8" }).trim();

type Seen = { url: string; headers: IncomingMessage["headers"] };
type Target = Parameters<typeof openWithKeyAt>[0];

const servers: Server[] = [];

/** 練習用の小さな応答役。受け取った通信を控える。 */
async function serve(handler: (request: IncomingMessage, response: ServerResponse) => void) {
  const seen: Seen[] = [];
  const server = createServer((request, response) => {
    seen.push({ url: request.url!, headers: request.headers });
    handler(request, response);
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, seen };
}

test.afterEach(async () => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});

const PAGE = `<!doctype html><meta charset="utf-8"><h1>税込計算</h1><button onclick="this.textContent='押した'">計算する</button><p>版：abc1234</p>`;
const reply = (response: ServerResponse, status: number, body = "", headers: Record<string, string> = {}) => {
  response.writeHead(status, { "content-type": "text/html; charset=utf-8", ...headers });
  response.end(body);
};

/** 失敗の文を受け取る。失敗しなければ、テストを失敗にする。 */
async function messageOf(action: Promise<unknown>): Promise<string> {
  try {
    await action;
  } catch (error) {
    const { message, stack, cause } = error as Error;
    return [message, stack, String(cause ?? "")].join("\n");
  }
  throw new Error("失敗しませんでした");
}

const quickScreen = { attempts: 1, intervalMs: 1, timeoutMs: 5_000 };
const keys = { clientId: CLIENT_ID, clientSecret: CLIENT_SECRET };

test("3: 保護のない本物のアプリは、鍵なしの確認で「見えてしまう」になる", async ({ baseURL }) => {
  const result = await runNoKeyCheck({ baseUrl: baseURL!, intervalMs: 1 });
  expect(result.verdict).toBe("見えてしまう");
});

test("4: 鍵ありの確認は、正しい版なら合格、違う版なら不合格", async ({ baseURL }) => {
  const input = { baseUrl: baseURL!, ...keys, ...quickScreen };
  expect(await checkScreen({ ...input, version: HEAD })).toMatchObject({ ok: true });
  const wrong = await checkScreen({ ...input, version: "0000000" });
  expect(wrong.ok).toBe(false);
  expect(wrong.reason).toContain("版が違います");
});

/** 登録したアドレスの見本。形は正しいが、架空の物。 */
const REGISTERED_URL = "https://app-starter-dev.fake-name.workers.dev";

/** 通信の代わりの物：登録したアドレスへの通信だけを、機械の中の相手へ向け替える。ほかの宛先は通信しない。 */
const redirectTo =
  (baseUrl: string): typeof fetch =>
  async (input, init) => {
    const url = String(input);
    if (!url.startsWith(`${REGISTERED_URL}/`)) throw new Error("登録したアドレスではない宛先です");
    return fetch(baseUrl + url.slice(REGISTERED_URL.length), init);
  };

/**
 * 鍵なしの確認を自動実行と同じ手順（check-no-key final）で動かし、手順が書いた結果を書き換えずに、
 * yml の判定の手順と、閉じる手順へ渡す。exitCode は鍵なしの確認の手順の終わりの番号。
 */
async function detectAndClose(baseUrl: string) {
  const temp = mkdtempSync(join(tmpdir(), "detect-"));
  const env = { RUNNER_TEMP: temp.replaceAll("\\", "/"), GITHUB_OUTPUT: join(temp, "out.txt").replaceAll("\\", "/") };
  try {
    const exitCode = await runCommand("check-no-key", ["final"], {
      env: { ...env, DEV_APP_URL: REGISTERED_URL },
      fetch: redirectTo(baseUrl),
      wait: async () => {},
      log: () => {},
    });
    const step = loadWorkflow("deploy-dev.yml").jobs.deploy.steps!.find((s) => s.id === "decide")!;
    writeFileSync(env.GITHUB_OUTPUT, "");
    runShell(step.run!, env);
    const commands: string[] = [];
    if (readFileSync(env.GITHUB_OUTPUT, "utf8").includes("close=true")) {
      await runCommand("close", [], {
        env,
        run: async (tool: string, args: string[]) => (commands.push([tool, ...args].join(" ")), { ok: true, output: "" }),
        log: () => {},
      });
    }
    return { exitCode, result: readResult(env), commands };
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

test("13: 見つけてから閉じるまで。保護のないアプリは閉じる命令が出て、ログインへ送る応答役は出ない", async ({ baseURL }) => {
  expect(await detectAndClose(baseURL!)).toEqual({
    exitCode: 1,
    result: "見えてしまう",
    commands: ["wrangler triggers deploy --config wrangler.closed.jsonc"],
  });
  const login = await serve((_request, response) =>
    reply(response, 302, "", { location: "https://fake-team.cloudflareaccess.com/cdn-cgi/access/login/x" }),
  );
  expect(await detectAndClose(login.baseUrl)).toEqual({ exitCode: 0, result: "合格", commands: [] });
});

test("9: 鍵ありの通信に別の場所への302が返ったら、送り先へ通信せず、不合格", async () => {
  const other = await serve((_request, response) => reply(response, 200, PAGE));
  const app = await serve((_request, response) => reply(response, 302, "", { location: `${other.baseUrl}/x` }));
  const result = await checkScreen({ baseUrl: app.baseUrl, ...keys, ...quickScreen, version: "abc1234" });
  expect(result.ok).toBe(false);
  expect(result.reason).toContain("転送");
  expect(other.seen).toEqual([]);
});

test("9: 画面の中の部品が転送しても、不合格。ほかのアドレスへの通信は止める", async () => {
  const other = await serve((_request, response) => reply(response, 200));
  const app = await serve((request, response) => {
    if (request.url === "/moved.js") return reply(response, 301, "", { location: `${other.baseUrl}/x.js` });
    reply(response, 200, `${PAGE}<script src="/moved.js"></script><img src="${other.baseUrl}/pixel.png">`);
  });
  const result = await checkScreen({ baseUrl: app.baseUrl, ...keys, ...quickScreen, version: "abc1234" });
  expect(result.ok).toBe(false);
  expect(other.seen).toEqual([]);
});

/** 架空の値を入れた access.env の見本を作る。メモ帳の保存（BOMと改行2文字）をまねる。 */
function writeAccessEnv(address: string) {
  const temp = mkdtempSync(join(tmpdir(), "access-"));
  const path = join(temp, "access.env");
  writeFileSync(
    path,
    `\uFEFFDEV_APP_URL=${address}\r\nCF_ACCESS_CLIENT_ID=${CLIENT_ID}\r\nCF_ACCESS_CLIENT_SECRET=${CLIENT_SECRET}\r\n`,
  );
  return { path, remove: () => rmSync(temp, { recursive: true, force: true }) };
}

test("17: access.env を読む。鍵なしの使い方では、アドレスの行だけを取り出す", () => {
  const file = writeAccessEnv("https://app-starter-dev.fake-name.workers.dev");
  try {
    expect(readAccessEnv(file.path, { withKeys: false })).toEqual({ baseUrl: "https://app-starter-dev.fake-name.workers.dev" });
    expect(loadTarget(file.path, { withKeys: true })).toEqual({
      baseUrl: "https://app-starter-dev.fake-name.workers.dev",
      clientId: CLIENT_ID,
      clientSecret: CLIENT_SECRET,
    });
  } finally {
    file.remove();
  }
});

test("17: 入口は、アドレスの形が違えば、値を出さずに止まる", async () => {
  const file = writeAccessEnv("http://fake-name.example.com");
  try {
    for (const withKeys of [true, false]) {
      let message = "";
      try {
        loadTarget(file.path, { withKeys });
      } catch (error) {
        message = (error as Error).message;
      }
      expect(message).toContain("アドレスの登録が違います");
      expect(message).not.toContain("fake-name");
    }
  } finally {
    file.remove();
  }
});

test("17: 鍵ありは、開いた後に、押す、読み直すができ、全部の通信に鍵が付く", async () => {
  const app = await serve((_request, response) => reply(response, 200, PAGE));
  const file = writeAccessEnv(app.baseUrl);
  try {
    await openWithKeyAt(readAccessEnv(file.path, { withKeys: true }) as Target, async (page) => {
      await page.getByRole("button", { name: "計算する" }).click();
      await expect(page.getByRole("button", { name: "押した" })).toBeVisible();
      await page.reload();
      await expect(page.getByRole("button", { name: "計算する" })).toBeVisible();
    });
  } finally {
    file.remove();
  }
  expect(app.seen.length).toBeGreaterThan(1);
  for (const { headers } of app.seen) {
    expect(headers["cf-access-client-id"]).toBe(CLIENT_ID);
    expect(headers["cf-access-client-secret"]).toBe(CLIENT_SECRET);
  }
});

test("17: 操作の途中で失敗しても、出る文に鍵の値とアドレスがない", async () => {
  const app = await serve((_request, response) => reply(response, 200, PAGE));
  const target = { baseUrl: app.baseUrl, ...keys };
  const message = await messageOf(
    openWithKeyAt(target, async (page) => {
      throw new Error(`失敗 ${page.url()} ${CLIENT_ID} ${CLIENT_SECRET}`);
    }),
  );
  expect(message).toContain("失敗");
  const playwrightMessage = await messageOf(openWithKeyAt(target, (page) => page.goto("http://127.0.0.1:1/x?" + CLIENT_SECRET)));
  for (const text of [message, playwrightMessage]) {
    expect(text).not.toContain(CLIENT_ID);
    expect(text).not.toContain(CLIENT_SECRET);
    expect(text).not.toContain(app.baseUrl.replace("http://", ""));
  }
});

test("17: ログインの画面まで：鍵を付けず、着いたログインの画面で操作を続けられる", async () => {
  const app = await serve((request, response) => {
    if (request.url === "/") return reply(response, 302, "", { location: "/cdn-cgi/access/login/x" });
    reply(response, 200, "<button onclick=\"this.textContent='送った'\">送る</button>");
  });
  const isLogin = (address: string) => address.startsWith(`${app.baseUrl}/cdn-cgi/access/login`);
  let operated = false;
  await openLoginScreenAt(
    { baseUrl: app.baseUrl },
    async (page) => {
      await page.getByRole("button", { name: "送る" }).click();
      operated = true;
    },
    { isLogin },
  );
  expect(operated).toBe(true);
  for (const { headers } of app.seen) {
    expect(headers["cf-access-client-id"]).toBeUndefined();
    expect(headers["cf-access-client-secret"]).toBeUndefined();
  }
});

test("17: ログインの画面まで：200が返れば「見えてしまう」、ほかの画面なら渡さずに失敗", async () => {
  let operated = false;
  const operate = async () => void (operated = true);
  const open = await serve((_request, response) => reply(response, 200, PAGE));
  expect(await messageOf(openLoginScreenAt({ baseUrl: open.baseUrl }, operate))).toContain("見えてしまう");
  const missing = await serve((_request, response) => reply(response, 404));
  const message = await messageOf(openLoginScreenAt({ baseUrl: missing.baseUrl }, operate));
  expect(message).toContain("ログインの画面へ送られませんでした");
  expect(message).not.toContain(missing.baseUrl.replace("http://", ""));
  expect(operated).toBe(false);
});

test("17: 1つだけ開く：送り先へ通信せず、番号と判定だけを返す。鍵は付けない", async () => {
  const other = await serve((_request, response) => reply(response, 200));
  const app = await serve((_request, response) => reply(response, 302, "", { location: `${other.baseUrl}/x` }));
  const result = await openOneAt({ baseUrl: app.baseUrl }, "/");
  expect(result).toEqual({ status: 302, sentToLogin: false });
  expect(app.seen).toHaveLength(1);
  expect(app.seen[0].headers["cf-access-client-id"]).toBeUndefined();
  expect(app.seen[0].headers["user-agent"]).toBe("dev-deploy-check/1.0");
  expect(other.seen).toEqual([]);
});

test("17: 1つだけ開く：/ 1つで始まらない物は、通信せずに止まる", async () => {
  const app = await serve((_request, response) => reply(response, 404));
  for (const place of ["//example.com/", "https://example.com/", "/\\example.com/", "/\t/example.com/", "x", ""]) {
    expect(await messageOf(openOneAt({ baseUrl: app.baseUrl }, place))).toContain("/ 1つで始まる場所");
  }
  expect(app.seen).toEqual([]);
});

test("17: 1つだけ開く：200が返れば「見えてしまう」で失敗", async () => {
  const app = await serve((_request, response) => reply(response, 200));
  expect(await messageOf(openOneAt({ baseUrl: app.baseUrl }, "/"))).toContain("見えてしまう");
});
