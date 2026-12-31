// 自動テスト2：練習用の小さな応答役に、鍵なしの確認を行う。待つ時間は短くする。
// もとになる設計：docs/features/反映とログイン.md（5章、11章、12章）
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, test } from "vitest";
import { runNoKeyCheck } from "../../scripts/no-key-check.mjs";
import { FAKE } from "./helpers/fakes";

type Handler = (request: IncomingMessage, response: ServerResponse, round: number) => void;

let server: Server | undefined;
let seen: IncomingMessage["headers"][] = [];

async function start(handler: Handler): Promise<string> {
  seen = [];
  let count = 0;
  server = createServer((request, response) => {
    const round = Math.floor(count++ / 4);
    seen.push(request.headers);
    handler(request, response, round);
  });
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

afterEach(async () => {
  server?.closeAllConnections();
  await new Promise((resolve) => (server ? server.close(resolve) : resolve(null)));
  server = undefined;
});

const reply = (response: ServerResponse, status: number, location?: string) => {
  response.writeHead(status, location ? { location } : {});
  response.end();
};
const toLogin: Handler = (_request, response) => reply(response, 302, FAKE.login);
const check = (baseUrl: string) => runNoKeyCheck({ baseUrl, intervalMs: 1, timeoutMs: 200 });

describe("鍵なしの確認", () => {
  test.each<[string, Handler, string]>([
    ["全部ログインへの302", toLogin, "合格"],
    ["/ だけ302でほかは200", (request, response) => (request.url === "/" ? reply(response, 302, FAKE.login) : reply(response, 200)), "見えてしまう"],
    ["全部404", (_request, response) => reply(response, 404), "保護を確かめられない"],
    ["全部500", (_request, response) => reply(response, 500), "保護を確かめられない"],
    ["別の場所への302", (_request, response) => reply(response, 302, "https://example.com/x"), "保護を確かめられない"],
    ["返事なし", () => {}, "つながらない"],
  ])("%s → %s", async (_label, handler, verdict) => {
    expect((await check(await start(handler))).verdict).toBe(verdict);
  }, 20_000);

  test("4つの決まった場所を、鍵を付けず、決めた名乗りで開く", async () => {
    const paths: string[] = [];
    const baseUrl = await start((request, response) => {
      paths.push(request.url!);
      reply(response, 302, FAKE.login);
    });
    await check(baseUrl);
    expect(paths.slice(0, 4).sort()).toEqual(["/", "/_next/static/no-such.css", "/_next/static/no-such.js", "/no-such-page"]);
    for (const headers of seen) {
      expect(headers["user-agent"]).toBe("dev-deploy-check/1.0");
      expect(headers["cf-access-client-id"]).toBeUndefined();
      expect(headers["cf-access-client-secret"]).toBeUndefined();
    }
  });

  const statusFor: Record<string, (request: IncomingMessage) => number> = {
    ログイン: () => 302,
    404: () => 404,
    500: () => 500,
    ファイルだけ404: (request) => (request.url!.startsWith("/_next/") ? 404 : 302),
  };
  const example = (kinds: string[]): Handler => (request, response, round) => {
    const kind = kinds[Math.min(round, kinds.length - 1)];
    if (kind === "返事なし") return;
    const status = statusFor[kind](request);
    reply(response, status, status === 302 ? FAKE.login : undefined);
  };

  test.each([
    ["3回目で合格", ["ログイン"], "合格", 3],
    ["4回目で合格", ["404", "ログイン", "ログイン", "ログイン"], "合格", 4],
    ["続かない", ["ログイン", "ログイン", "500", "ログイン", "ログイン", "返事なし"], "保護を確かめられない", 6],
    ["ファイルだけ404が6回", ["ファイルだけ404"], "保護を確かめられない", 6],
  ])("5章の例：%s", async (_label, kinds, verdict, attempts) => {
    const result = await check(await start(example(kinds)));
    expect(result.verdict).toBe(verdict);
    expect(result.attempts).toBe(attempts);
  }, 20_000);

  test("回の間は決めた時間だけ待ち、見本の後は18回まで行う", async () => {
    const waits: number[] = [];
    const baseUrl = await start((_request, response) => reply(response, 404));
    const result = await runNoKeyCheck({ baseUrl, maxRounds: 18, wait: async (ms: number) => void waits.push(ms) });
    expect(result.attempts).toBe(18);
    expect(waits).toEqual(Array(17).fill(10_000));
  });
});
