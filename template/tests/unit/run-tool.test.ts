// 道具を動かして出力を受け取る部品。もとになる設計：docs/features/反映とログイン.md（6章、12章）
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, test } from "vitest";
import { runProcess } from "../../scripts/run-tool.mjs";

const node = (code: string, timeoutMs?: number) => runProcess(process.execPath, ["-e", code], { timeoutMs });

describe("道具の実行", () => {
  test("両方の出力を受け取り、画面には流さない", async () => {
    const result = await node("console.log('a'); console.error('b')");
    expect(result).toEqual({ ok: true, output: expect.stringMatching(/a[\s\S]*b|b[\s\S]*a/), stdout: "a\n" });
  });

  test("失敗は ok が false", async () => {
    expect((await node("process.exit(2)")).ok).toBe(false);
  });

  test("時間を超えたら止めて、失敗にする", async () => {
    const started = Date.now();
    expect((await node("setInterval(() => {}, 1000)", 300)).ok).toBe(false);
    expect(Date.now() - started).toBeLessThan(5_000);
  });
});

// 子が、さらに孫（反映の道具の下で動く wrangler にあたる物）を起動する。孫の番号をファイルに書く。
const CHILD = `
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const grandchild = spawn(process.execPath, ["-e", "setTimeout(() => {}, 30000)"], { stdio: "ignore" });
fs.writeFileSync(process.argv[1] + ".tmp", String(grandchild.pid));
fs.renameSync(process.argv[1] + ".tmp", process.argv[1]);
setInterval(() => {}, 1000);
`;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** 動いているか。終わって片付け待ちの物は、動いていないと数える。 */
function isRunning(pid: number): boolean {
  try {
    return !/^\d+ \(.*\) Z/.test(readFileSync(`/proc/${pid}/stat`, "utf8"));
  } catch {
    return false;
  }
}

async function until(condition: () => boolean, limitMs = 3_000) {
  const deadline = Date.now() + limitMs;
  while (!condition() && Date.now() < deadline) await sleep(20);
  return condition();
}

/**
 * runProcess を呼ぶ別のプログラムを動かし、孫が起動したら stop を行う。
 * 取りやめの合図はプログラムを終わらせるので、テストとは別のプログラムにする。
 */
async function stopAndCheck(timeoutMs: number | undefined, stop: (runner: ReturnType<typeof spawn>) => void) {
  const temp = mkdtempSync(join(tmpdir(), "run-tool-"));
  const pidFile = join(temp, "grandchild.pid");
  const runner = join(temp, "runner.mjs");
  const moduleUrl = pathToFileURL(join(process.cwd(), "scripts", "run-tool.mjs")).href;
  writeFileSync(
    runner,
    `import { runProcess } from ${JSON.stringify(moduleUrl)};
await runProcess(process.execPath, ["-e", ${JSON.stringify(CHILD)}, ${JSON.stringify(pidFile)}], { timeoutMs: ${timeoutMs} });
`,
  );
  const process_ = spawn(process.execPath, [runner], { stdio: "ignore" });
  const exited = new Promise<number | null>((resolve) => process_.once("exit", (code) => resolve(code)));
  let grandchild = 0;
  try {
    expect(await until(() => existsSync(pidFile)), "孫が起動した").toBe(true);
    grandchild = Number(readFileSync(pidFile, "utf8"));
    stop(process_);
    const code = await Promise.race([exited, sleep(5_000).then(() => "終わらない")]);
    return { code, grandchildStopped: await until(() => !isRunning(grandchild)) };
  } finally {
    if (grandchild && isRunning(grandchild)) process.kill(grandchild, "SIGKILL");
    process_.kill("SIGKILL");
    rmSync(temp, { recursive: true, force: true });
  }
}

// まとめて止める仕組みは、反映の機械（Linux）の物。Windowsには同じ仕組みがない
describe.skipIf(process.platform !== "linux")("道具ごと止める（Linux）", () => {
  test("取りやめの合図（SIGINT）で、孫まで消える", async () => {
    const result = await stopAndCheck(undefined, (runner) => runner.kill("SIGINT"));
    expect(result).toEqual({ code: 130, grandchildStopped: true });
  }, 15_000);

  test("時間切れで、孫まで消える", async () => {
    const result = await stopAndCheck(1_500, () => {});
    expect(result).toEqual({ code: 0, grandchildStopped: true });
  }, 15_000);
});
