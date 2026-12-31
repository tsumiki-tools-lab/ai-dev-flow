// テストの中だけで使う、自動実行の模擬。実際の設定ファイル（yml）の手順の順番と条件を読み、
// 部品（scripts/steps.mjs）を代わりの通信と道具で動かす。失敗、取りやめ、機械の停止を差し込める。
// GitHubの条件の扱い：状態の関数がない条件には success() が前に付く。文字の比較は大文字小文字を区別しない。
// もとになる設計：docs/features/反映とログイン.md（3章、6章、7章、11章）
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runCommand } from "../../../scripts/steps.mjs";
import { FAKE, fakeFetch, fakeRun, type World } from "./fakes";
import { parseYaml, type Yaml } from "./yaml";

export type Step = {
  name?: string;
  id?: string;
  if?: string;
  uses?: string;
  run?: string;
  env?: Record<string, string>;
  "timeout-minutes"?: string;
  "continue-on-error"?: string;
};
export type Job = {
  needs?: string | string[];
  if?: string;
  steps?: Step[];
  outputs?: Record<string, string>;
  "timeout-minutes"?: string;
  uses?: string;
};
export type Workflow = {
  name: string;
  on: Record<string, Yaml>;
  concurrency: Record<string, string>;
  permissions: Record<string, string>;
  jobs: Record<string, Job>;
};

export function loadWorkflow(file: string): Workflow {
  return parseYaml(readFileSync(join(".github", "workflows", file), "utf8")) as unknown as Workflow;
}

type Value = string | boolean | null | undefined;
type Status = { success: boolean; cancelled: boolean; failure: boolean };
type Context = Record<string, unknown>;

/** 自動実行の条件の式を計算する（このリポジトリで使う範囲だけ）。 */
export function evaluate(expression: string, context: Context, status: Status): Value {
  const source = expression.replace(/^\$\{\{/, "").replace(/\}\}$/, "");
  const tokens = source.match(/'(?:[^']|'')*'|==|!=|&&|\|\||[()!]|[A-Za-z_][\w.-]*/g) ?? [];
  let position = 0;
  const equals = (a: Value, b: Value) => {
    if (typeof a === "string" && typeof b === "string") return a.toLowerCase() === b.toLowerCase();
    const number = (value: Value) => (value === null || value === undefined ? 0 : Number(value));
    if (typeof a === typeof b) return a === b;
    return number(a) === number(b);
  };
  function primary(): Value {
    const token = tokens[position++];
    if (token === "!") return !primary();
    if (token === "(") {
      const value = or();
      position += 1;
      return value;
    }
    if (token.startsWith("'")) return token.slice(1, -1).replaceAll("''", "'");
    if (token === "true" || token === "false") return token === "true";
    if (tokens[position] === "(") {
      position += 2;
      if (token === "always") return true;
      return status[token as keyof Status];
    }
    let value: unknown = context;
    for (const key of token.split(".")) value = (value as Context | undefined)?.[key];
    return value as Value;
  }
  function comparison(): Value {
    let value = primary();
    while (tokens[position] === "==" || tokens[position] === "!=") {
      const operator = tokens[position++];
      const same = equals(value, primary());
      value = operator === "==" ? same : !same;
    }
    return value;
  }
  function and(): Value {
    let value = comparison();
    while (tokens[position] === "&&") {
      position += 1;
      const right = comparison();
      value = value ? right : value;
    }
    return value;
  }
  function or(): Value {
    let value = and();
    while (tokens[position] === "||") {
      position += 1;
      const right = and();
      value = value ? value : right;
    }
    return value;
  }
  return or();
}

function shouldRun(condition: string | undefined, context: Context, status: Status): boolean {
  if (condition === undefined) return status.success;
  const hasStatusFunction = /\b(success|always|cancelled|failure)\s*\(/.test(condition);
  const value = Boolean(evaluate(condition, context, status));
  return hasStatusFunction ? value : status.success && value;
}

function substitute(text: string, context: Context, status: Status): string {
  return text.replace(/\$\{\{(.*?)\}\}/g, (_match, expression: string) =>
    String(evaluate(expression, context, status) ?? ""),
  );
}

function bashPath(): string {
  if (process.platform !== "win32") return "bash";
  const execPath = execFileSync("git", ["--exec-path"], { encoding: "utf8" }).trim();
  return join(execPath, "..", "..", "..", "bin", "bash.exe");
}

/** yml の中の shell の手順を、実際の bash で動かす。 */
export function runShell(script: string, env: Record<string, string>): void {
  execFileSync(bashPath(), ["-e", "-c", script], {
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, ...env } as unknown as NodeJS.ProcessEnv,
    encoding: "utf8",
    stdio: "pipe",
  });
}

export type Interrupt = {
  /** 手順の名前。同じ名前があれば、最初に動く物 */
  step: string;
  job?: string;
  /** fail: 手順が失敗。cancel: 動いている間に取りやめ。cancel-before: 始まる前に取りやめ。crash: 機械が落ちる */
  kind: "fail" | "cancel" | "cancel-before" | "crash";
  done?: boolean;
};

export type Scenario = {
  file: "deploy-dev.yml" | "operate-dev.yml";
  world: World;
  /** wrangler.jsonc の指定（開ける=true） */
  opens?: boolean;
  inputs?: { action: string; version: string };
  verified?: string;
  appUrl?: string;
  interrupt?: Interrupt;
};

export type StepRecord = { job: string; name: string; outcome: "success" | "failure" | "cancelled" | "skipped" };
export type Simulation = {
  steps: StepRecord[];
  jobs: Record<string, { result: string; outputs: Record<string, string> }>;
  log: string[];
};

/** 走った手順の名前（飛ばした物は除く）。 */
export const ran = (simulation: Simulation, job?: string) =>
  simulation.steps.filter((s) => s.outcome !== "skipped" && (!job || s.job === job)).map((s) => s.name);

export async function simulate(scenario: Scenario): Promise<Simulation> {
  const { file, world, opens = true, interrupt } = scenario;
  const workflow = loadWorkflow(file);
  const simulation: Simulation = { steps: [], jobs: {}, log: [] };
  const appUrl = scenario.appUrl ?? FAKE.appUrl;
  const verified = scenario.verified ?? "true";
  let cancelled = false;

  simulation.jobs.verify = { result: "success", outputs: { verified } };
  const base: Context = {
    secrets: {
      CLOUDFLARE_API_TOKEN: FAKE.token,
      CLOUDFLARE_ACCOUNT_ID: FAKE.accountId,
      DEV_APP_URL: appUrl,
      CF_ACCESS_CLIENT_ID: FAKE.clientId,
      CF_ACCESS_CLIENT_SECRET: FAKE.clientSecret,
    },
    inputs: scenario.inputs ?? {},
    github: {
      token: "fake-github-token",
      ref: "refs/heads/main",
    },
    vars: { DEV_DEPLOY: "on" },
  };

  const jobIds = Object.keys(workflow.jobs).filter((id) => !["verify", "checks", "not-deployed"].includes(id));
  for (const jobId of jobIds) {
    const job = workflow.jobs[jobId];
    const needs = [job.needs ?? []].flat();
    const needsContext = Object.fromEntries(needs.map((id) => [id, simulation.jobs[id]]));
    const needsOk = needs.every((id) => simulation.jobs[id]?.result === "success");
    const jobStatus: Status = { success: needsOk && !cancelled, cancelled, failure: !needsOk };
    if (!shouldRun(job.if, { ...base, needs: needsContext }, jobStatus)) {
      simulation.jobs[jobId] = { result: "skipped", outputs: {} };
      continue;
    }

    const temp = mkdtempSync(join(tmpdir(), "workflow-sim-"));
    const recordPath = join(temp, "check-result.txt");
    const steps: Context = {};
    let failed = false;
    let crashed = false;
    for (const step of job.steps ?? []) {
      const name = step.name ?? step.uses ?? "";
      const hit = interrupt && !interrupt.done && interrupt.step === name && (interrupt.job ?? jobIds[0]) === jobId;
      if (hit && interrupt.kind === "cancel-before") {
        cancelled = true;
        interrupt.done = true;
      }
      const status: Status = { success: !failed && !cancelled, cancelled, failure: failed };
      const context = { ...base, needs: needsContext, steps };
      if (!shouldRun(step.if, context, status)) {
        simulation.steps.push({ job: jobId, name, outcome: "skipped" });
        continue;
      }
      const interrupted = hit && interrupt.kind !== "cancel-before";
      if (interrupted) interrupt.done = true;

      const outputFile = join(temp, "output.txt");
      writeFileSync(outputFile, "");
      const env: Record<string, string> = {
        RUNNER_TEMP: temp.replaceAll("\\", "/"),
        GITHUB_OUTPUT: outputFile.replaceAll("\\", "/"),
        GITHUB_SHA: FAKE.sha,
        GITHUB_REPOSITORY: "fake-owner/next-app",
      };
      for (const [key, value] of Object.entries(step.env ?? {})) env[key] = substitute(value, context, status);

      let ok = true;
      let before: string | null = null;
      const breakNow = () => {
        // 途中で止まった時に残るのは、その時までに書いた結果だけ
        before = existsSync(recordPath) ? readFileSync(recordPath, "utf8") : null;
        throw new Error("interrupted");
      };
      const script = step.run?.trim() ?? "";
      const command = /^exec node scripts\/dev-ops\.mjs (.+)$/.exec(substitute(script, context, status));
      if (command) {
        const [commandName, ...args] = command[1].split(/\s+/);
        const run = fakeRun(world, opens);
        const fetch = fakeFetch(world);
        const code = await runCommand(commandName, args, {
          env,
          run: interrupted ? async () => breakNow() : run,
          fetch: interrupted ? async () => breakNow() : fetch,
          wait: async () => {},
          log: (line: string) => simulation.log.push(line),
          readConfig: () => fakeConfig(opens),
          checkScreen: async () => {
            if (interrupted) breakNow();
            world.screenChecks += 1;
            return { ok: true, reason: "" };
          },
        });
        ok = code === 0;
      } else if (script && !/^(npm |npx |sleep )/.test(script)) {
        runShell(substitute(script, context, status), env);
      }
      if (interrupted) {
        ok = false;
        // 通信や道具を使う部品は、止まる直前の結果に戻す
        if (before !== null) writeFileSync(recordPath, before);
        if (interrupt.kind === "cancel") cancelled = true;
        if (interrupt.kind === "crash") crashed = true;
      }

      const outputs: Record<string, string> = {};
      for (const line of readFileSync(outputFile, "utf8").split("\n")) {
        const at = line.indexOf("=");
        if (at > 0 && !interrupted) outputs[line.slice(0, at)] = line.slice(at + 1).trim();
      }
      const outcome = ok ? "success" : interrupted && interrupt.kind !== "fail" ? "cancelled" : "failure";
      if (step.id) steps[step.id] = { outputs, outcome };
      simulation.steps.push({ job: jobId, name, outcome });
      if (!ok) failed = true;
      if (crashed) break;
    }

    const outputs: Record<string, string> = {};
    if (!crashed) {
      const context = { ...base, needs: needsContext, steps };
      const status: Status = { success: !failed, cancelled, failure: failed };
      for (const [key, value] of Object.entries(job.outputs ?? {})) outputs[key] = substitute(value, context, status);
    }
    simulation.jobs[jobId] = {
      result: crashed || failed ? "failure" : cancelled ? "cancelled" : "success",
      outputs,
    };
    rmSync(temp, { recursive: true, force: true });
  }
  return simulation;
}

/** 点検の部品に渡す、架空の設定。 */
export function fakeConfig(opens: boolean) {
  const off = { name: "app-starter-dev", workers_dev: false, preview_urls: false };
  return { app: { ...off, workers_dev: opens }, probe: { ...off }, closed: { ...off }, workflows: {} };
}
