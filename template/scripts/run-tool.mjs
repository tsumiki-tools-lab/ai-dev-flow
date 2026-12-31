// wrangler と opennextjs-cloudflare を動かし、出力を受け取る。出力は、直接、記録に流さない。
// 呼ぶ側が伏せ字にしてから出す。取りやめや時間切れの時は、下で動いている道具ごと止める
// （残った道具が、閉じた後にアドレスを開けないようにするため）。
// もとになる設計：docs/features/反映とログイン.md（6章、12章「wranglerの出力」）
import { spawn } from "node:child_process";
import { join } from "node:path";

const TOOL_SCRIPTS = {
  wrangler: ["node_modules", "wrangler", "bin", "wrangler.js"],
  "opennextjs-cloudflare": ["node_modules", "@opennextjs", "cloudflare", "dist", "cli", "index.js"],
};

/**
 * プログラムを動かして、終わるまで待つ。
 * @param {string} command
 * @param {string[]} args
 * @param {{ env?: NodeJS.ProcessEnv, timeoutMs?: number }} [options] timeoutMs はミリ秒
 * @returns {Promise<{ ok: boolean, output: string, stdout: string }>} ok は正常に終わった時だけ true。
 *   output は両方の出力、stdout は標準の出力だけ（結果を読み取る時に、注意書きが混ざらないようにする）。
 *   エラーは投げない。
 */
export function runProcess(command, args, { env = process.env, timeoutMs } = {}) {
  return new Promise((resolve) => {
    const ownGroup = process.platform !== "win32";
    const child = spawn(command, args, { env, detached: ownGroup, stdio: ["ignore", "pipe", "pipe"] });
    const chunks = [];
    const stdoutChunks = [];
    child.stdout.on("data", (chunk) => {
      chunks.push(chunk);
      stdoutChunks.push(chunk);
    });
    child.stderr.on("data", (chunk) => chunks.push(chunk));

    const killTree = () => {
      try {
        if (ownGroup) process.kill(-child.pid, "SIGKILL");
        else child.kill("SIGKILL");
      } catch {
        // もう終わっている
      }
    };
    const stop = () => {
      killTree();
      process.exit(130);
    };
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);

    let timer;
    const finish = (ok) => {
      clearTimeout(timer);
      process.removeListener("SIGINT", stop);
      process.removeListener("SIGTERM", stop);
      child.stdout.destroy();
      child.stderr.destroy();
      const text = (parts) => Buffer.concat(parts).toString("utf8");
      resolve({ ok, output: text(chunks), stdout: text(stdoutChunks) });
    };
    if (timeoutMs) {
      timer = setTimeout(() => {
        killTree();
        finish(false);
      }, timeoutMs);
    }
    child.once("error", () => finish(false));
    child.once("close", (code) => finish(code === 0));
  });
}

/**
 * このリポジトリに入っている道具を動かす。
 * @param {"wrangler" | "opennextjs-cloudflare"} tool
 * @param {string[]} args
 * @param {{ env: NodeJS.ProcessEnv, timeoutMs?: number }} options env はこの手順の環境変数
 * @returns {Promise<{ ok: boolean, output: string, stdout: string }>}
 */
export function runTool(tool, args, { env, timeoutMs }) {
  const script = join(process.cwd(), ...TOOL_SCRIPTS[tool]);
  return runProcess(process.execPath, [script, ...args], {
    env: { ...env, WRANGLER_SEND_METRICS: "false" },
    timeoutMs,
  });
}
