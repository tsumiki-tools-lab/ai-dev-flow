// テストの中だけで使う、本物の wrangler と OpenNext を、手元の偽の相手に向けて動かす用意。
// 本物のCloudflareへは、つながらないようにする：鍵とアカウント番号は架空の物、環境変数は一から作る
// （このPCの鍵も wrangler のログインも引き継がない）、使用状況の送信などを切る、
// 外へ出る通信は代理（偽の相手）に集めて、断る。
// 組み立てた物は使わず、一時フォルダに小さな代わりを作る（単体テストは、組み立ての前に動くため）。
// もとになる設計：docs/features/反映とログイン.md（11章の7、12章「反映」）
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

export type FakeCloudflare = {
  /** APIに来た問い合わせ（方法と場所、中身） */
  requests: { line: string; body: string }[];
  /** 外へ出ようとした通信（代理に来た物）。1件もないのが正しい */
  outbound: string[];
  url: string;
  close: () => Promise<void>;
};

export async function startFakeCloudflare(): Promise<FakeCloudflare> {
  const requests: FakeCloudflare["requests"] = [];
  const outbound: string[] = [];
  const server = createServer((request, response) => {
    // 代理として使われた時は、場所が http:// から始まる
    if (request.url!.startsWith("http")) {
      outbound.push(request.url!);
      response.writeHead(403).end();
      return;
    }
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      requests.push({ line: `${request.method} ${request.url}`, body: Buffer.concat(chunks).toString("utf8") });
      // 置き場所の情報は「まだない」と返し、新しく送る流れにする
      const missing = request.url!.includes("/workers/services/");
      response.writeHead(missing ? 404 : 200, { "content-type": "application/json" });
      const address = { enabled: false, previews_enabled: false };
      const result = request.url!.endsWith("/deployments")
        ? { deployments: [] }
        : request.url!.endsWith("/subdomain")
          ? address
          : { subdomain: address };
      const errors = missing ? [{ code: 10090, message: "not found" }] : [];
      response.end(JSON.stringify({ success: !missing, errors, messages: [], result }));
    });
  });
  server.on("connect", (request, socket) => {
    outbound.push(request.url!);
    socket.end("HTTP/1.1 403 Forbidden\r\n\r\n");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    requests,
    outbound,
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: async () => {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

const override = (wrapper: string) => ({
  wrapper,
  converter: "edge",
  proxyExternalRequest: "fetch",
  incrementalCache: "dummy",
  tagCache: "dummy",
  queue: "dummy",
});
/** OpenNextの反映が受け付ける、一番小さな形の設定。 */
const OPEN_NEXT_CONFIG = {
  default: { override: override("cloudflare-node") },
  edgeExternals: ["node:crypto"],
  middleware: { external: true, override: override("cloudflare-edge") },
};

/** wrangler と OpenNext の読み書き先。組み立てた物の代わりと、設定ファイルを置く。 */
export function makeToolProject(extraFiles: Record<string, string> = {}) {
  const root = mkdtempSync(join(tmpdir(), "tool-project-"));
  const files: Record<string, string> = {
    "package.json": JSON.stringify({ name: "tool-project", private: true, type: "module" }),
    "package-lock.json": JSON.stringify({ name: "tool-project", lockfileVersion: 3, packages: {} }),
    "wrangler.jsonc": JSON.stringify({
      name: "app-starter-dev",
      main: ".open-next/worker.js",
      compatibility_date: "2026-12-16",
      workers_dev: false,
      preview_urls: false,
    }),
    ".open-next/worker.js": "export default { fetch() { return new Response('ok'); } };\n",
    ".open-next/.build/open-next.config.edge.mjs": `export default ${JSON.stringify(OPEN_NEXT_CONFIG)};\n`,
    ...extraFiles,
  };
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(join(root, name, ".."), { recursive: true });
    writeFileSync(join(root, name), content);
  }
  // 入っている道具を、そのまま使う（ダウンロードしない）
  const modules = join(root, "node_modules");
  symlinkSync(join(process.cwd(), "node_modules"), modules, "junction");
  return {
    root,
    remove: () => {
      // 先につなぎだけを外す。中身（リポジトリの node_modules）は消さない
      unlinkSync(modules);
      rmSync(root, { recursive: true, force: true });
    },
  };
}

/** 一から作る環境変数。このPCの鍵やログインは引き継がない。 */
export function isolatedEnv(root: string, fake: FakeCloudflare): Record<string, string> {
  const home = join(root, "home");
  mkdirSync(home, { recursive: true });
  const system = Object.fromEntries(
    ["PATH", "SystemRoot", "ComSpec", "PATHEXT"].flatMap((name) =>
      process.env[name] ? [[name, process.env[name]!]] : [],
    ),
  );
  return {
    ...system,
    HOME: home,
    USERPROFILE: home,
    APPDATA: home,
    LOCALAPPDATA: home,
    XDG_CONFIG_HOME: home,
    TEMP: home,
    TMP: home,
    TMPDIR: home,
    CI: "true",
    CLOUDFLARE_API_BASE_URL: `${fake.url}/client/v4`,
    CLOUDFLARE_API_TOKEN: "fake-api-token-0000",
    CLOUDFLARE_ACCOUNT_ID: "0123456789abcdef0123456789abcdef",
    CLOUDFLARE_CF_FETCH_ENABLED: "false",
    WRANGLER_SEND_METRICS: "false",
    WRANGLER_SEND_ERROR_REPORTS: "false",
    WRANGLER_HIDE_BANNER: "true",
    HTTP_PROXY: fake.url,
    HTTPS_PROXY: fake.url,
    NO_PROXY: "127.0.0.1,localhost",
    npm_config_offline: "true",
    npm_config_update_notifier: "false",
  };
}
