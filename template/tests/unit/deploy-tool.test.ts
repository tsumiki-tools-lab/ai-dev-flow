// 自動テスト7（本物の道具に印を通す）と、反映で使う設定ファイル。
// 反映の手順が出す命令を、本物の opennextjs-cloudflare と wrangler に渡し、手元の偽の相手に送らせる。
// 本物のCloudflareへは、つながらない（helpers/fake-cloudflare.ts）。
// もとになる設計：docs/features/反映とログイン.md（11章の7、12章「反映」）
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { runTool } from "../../scripts/run-tool.mjs";
import { runCommand } from "../../scripts/steps.mjs";
import { isolatedEnv, makeToolProject, startFakeCloudflare } from "./helpers/fake-cloudflare";

/** 反映の手順を、本物の道具で動かす。戻り値は、偽の相手が受け取った物。 */
async function deployWithRealTools(version: string, extraFiles: Record<string, string> = {}) {
  const fake = await startFakeCloudflare();
  const project = makeToolProject(extraFiles);
  const record = mkdtempSync(join(tmpdir(), "record-"));
  const before = process.cwd();
  const log: string[] = [];
  try {
    const env = isolatedEnv(project.root, fake);
    process.chdir(project.root);
    const code = await runCommand("deploy-content", ["closed"], {
      env: { RUNNER_TEMP: record, GITHUB_SHA: version + "0".repeat(33) },
      run: (tool: string, args: string[]) =>
        runTool(tool as "wrangler", args, { env: env as unknown as NodeJS.ProcessEnv, timeoutMs: 60_000 }),
      log: (line: string) => log.push(line),
    });
    const uploads = fake.requests.filter((request) => request.line.startsWith("PUT "));
    return { code, uploads, outbound: fake.outbound, log: log.join("\n") };
  } finally {
    process.chdir(before);
    project.remove();
    rmSync(record, { recursive: true, force: true });
    await fake.close();
  }
}

const tagOf = (body: string) => /"workers\/tag":("[^"]*"|[^,}]*)/.exec(body)?.[1];

describe("本物の道具での反映（偽の相手）", () => {
  test.each(["abc1234", "12345e6", "0012345", "1234567"])("版 %s の印が、文字のまま届く", async (version) => {
    const result = await deployWithRealTools(version);
    expect(result.code, result.log).toBe(0);
    expect(result.uploads).toHaveLength(1);
    expect(tagOf(result.uploads[0].body)).toBe(`"v-${version}"`);
    expect(result.outbound).toEqual([]);
  }, 90_000);

  test("wrangler.json が足されていても、点検した wrangler.jsonc が使われる", async () => {
    const other = JSON.stringify({ name: "other-worker", main: ".open-next/worker.js", compatibility_date: "2026-12-16" });
    const result = await deployWithRealTools("abc1234", { "wrangler.json": other });
    expect(result.uploads.map((upload) => upload.line.split("?")[0]), result.log).toEqual([
      "PUT /client/v4/accounts/0123456789abcdef0123456789abcdef/workers/scripts/app-starter-dev",
    ]);
    expect(result.outbound.filter((host) => !host.startsWith("registry.npmjs.org"))).toEqual([]);
  }, 90_000);
});
