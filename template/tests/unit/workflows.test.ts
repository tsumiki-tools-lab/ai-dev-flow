// 自動テスト6、10、15(2)と、6章の表「途中で止まった時」。実際の yml の手順と条件を読んで確かめる。
// もとになる設計：docs/features/反映とログイン.md（3章、6章、7章、11章、12章）
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { makeWorld, type Content, type World } from "./helpers/fakes";
import {
  evaluate, loadWorkflow, ran, runShell, simulate, type Interrupt, type Scenario, type Step,
} from "./helpers/workflow";

const deploy = loadWorkflow("deploy-dev.yml");
const operate = loadWorkflow("operate-dev.yml");
const steps = (job: { steps?: Step[] }) => job.steps ?? [];
const find = (job: { steps?: Step[] }, name: string) => steps(job).filter((step) => step.name === name);
const CONFIRM = "閉じたことを確かめる";

/** 判定の手順（yml の中の shell）を、実際に動かす。 */
function decide(job: { steps?: Step[] }, result: string | null): string {
  const temp = mkdtempSync(join(tmpdir(), "decide-"));
  try {
    const output = join(temp, "output.txt");
    writeFileSync(output, "");
    if (result !== null) writeFileSync(join(temp, "check-result.txt"), result);
    const [step] = find(job, "閉じるかどうかを判定する");
    runShell(step.run!, { RUNNER_TEMP: temp.replaceAll("\\", "/"), GITHUB_OUTPUT: output.replaceAll("\\", "/") });
    return /^close=(.*)$/m.exec(readFileSync(output, "utf8"))![1];
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

const KEEP = ["始める前", "合格", "閉じた"];
const CLOSE_RESULTS = [
  "確認中", "送る前の合格", "見えてしまう", "保護を確かめられない", "つながらない",
  "閉じたと確かめられない", "", null, "知らない文字",
];

describe("閉じるかどうかの判定（6）", () => {
  const jobs = [
    ["反映", deploy.jobs.deploy, deploy, "deploy"],
    ["止める・戻す", operate.jobs.operate, operate, "operate"],
  ] as const;

  test.each(jobs)("%s の判定の手順", (_label, job) => {
    for (const result of KEEP) expect(decide(job, result), result).toBe("false");
    for (const result of CLOSE_RESULTS) expect(decide(job, result), String(result)).toBe("true");
  }, 60_000);

  test.each(jobs)("%s の、別の機械で閉じる条件も同じ", (_label, _job, workflow, id) => {
    const condition = workflow.jobs["close-if-needed"].if!;
    const closes = (result: string, output: string | undefined) =>
      evaluate(condition, { needs: { [id]: { result, outputs: { result: output } } } },
        { success: false, cancelled: false, failure: true });
    for (const jobResult of ["success", "failure", "cancelled"]) {
      for (const value of KEEP) expect(closes(jobResult, value)).toBe(false);
      for (const value of [...CLOSE_RESULTS, undefined]) expect(closes(jobResult, value ?? undefined)).toBe(true);
    }
    expect(closes("skipped", undefined)).toBe(false);
  });
});

describe("自動実行の設定（10、15）", () => {
  test("同じ組で1つずつ動き、「閉じる」の時だけ、動いている物を取りやめる", () => {
    expect(deploy.concurrency).toEqual({ group: "deploy-dev", "cancel-in-progress": "false" });
    expect(operate.concurrency.group).toBe("deploy-dev");
    for (const [action, expected] of [["閉じる", true], ["戻す", false], ["確認", false]] as const) {
      const value = evaluate(operate.concurrency["cancel-in-progress"], { inputs: { action } },
        { success: true, cancelled: false, failure: false });
      expect(value).toBe(expected);
    }
  });

  test("手で動かす物は workflow_dispatch だけで、main 以外では動かない。時刻で動く物はない", () => {
    expect(Object.keys(operate.on)).toEqual(["workflow_dispatch"]);
    expect(Object.keys(deploy.on)).toEqual(["push"]);
    expect(operate.jobs.operate.if).toContain("github.ref == 'refs/heads/main'");
    for (const file of ["deploy-dev.yml", "operate-dev.yml", "ci.yml", "checks.yml"]) {
      expect(readFileSync(join(".github/workflows", file), "utf8")).not.toMatch(/schedule|cron/);
    }
    expect(deploy.permissions).toEqual({ contents: "read" });
    expect(operate.permissions).toEqual({ contents: "read" });
  });

  test.each([["反映", deploy.jobs.deploy], ["止める・戻す", operate.jobs.operate]])("%s の閉じる手順の条件", (_label, job) => {
    const all = steps(job);
    const decideIndex = all.findIndex((step) => step.name === "閉じるかどうかを判定する");
    expect(all[decideIndex].if).toBe("${{ always() }}");
    const condition = "${{ always() && steps.decide.outputs.close != 'false' }}";
    const [close, confirm] = all.slice(decideIndex + 1);
    expect([close.name, close.if]).toEqual(["閉じる", condition]);
    expect([confirm.name, confirm.if]).toEqual([CONFIRM, condition]);
  });

  test.each([["反映", deploy], ["止める・戻す", operate]])("%s の、別の機械で閉じる処理", (_label, workflow) => {
    const job = workflow.jobs["close-if-needed"];
    expect(job.if).toContain("always()");
    for (const step of steps(job)) expect(step.if, step.name).toBe("${{ always() }}");
    expect(find(job, "閉じる")).toHaveLength(1);
    expect(find(job, CONFIRM)).toHaveLength(1);
  });

  test("手動の「閉じる」では、「始める前」と書く手順が動かない", () => {
    const [write] = find(operate.jobs.operate, "結果に「始める前」と書く");
    const status = { success: true, cancelled: false, failure: false };
    expect(evaluate(write.if!, { inputs: { action: "閉じる" } }, status)).toBe(false);
    for (const action of ["戻す", "確認"]) expect(evaluate(write.if!, { inputs: { action } }, status)).toBe(true);
  });

  const everyJob = [...Object.values(deploy.jobs), ...Object.values(operate.jobs)].filter((job) => job.steps);

  test("鍵を使う処理は、最初の手順でアドレスを伏せ字に登録する", () => {
    for (const job of everyJob) {
      if (!steps(job).some((step) => JSON.stringify(step.env ?? {}).includes("secrets."))) continue;
      expect(steps(job)[0].run).toContain("::add-mask::");
    }
  });

  test("鍵は使う手順の env だけに渡し、npm ci と組み立てには渡さない", () => {
    for (const workflow of [deploy, operate]) {
      for (const job of Object.values(workflow.jobs)) {
        expect(JSON.stringify({ ...job, steps: undefined })).not.toContain("secrets.");
      }
    }
    for (const step of everyJob.flatMap(steps)) {
      const env = JSON.stringify(step.env ?? {});
      if (step.uses || /npm ci|npm run build|playwright install/.test(step.run ?? "")) {
        expect(env, step.name).not.toContain("secrets.");
      }
      if (env.includes("CLOUDFLARE_API_TOKEN")) expect(env).not.toContain("CF_ACCESS");
      expect(step.run ?? "", step.name).not.toContain("secrets.");
      expect(step["continue-on-error"], step.name).toBeUndefined();
    }
    const names = new Set(
      ["deploy-dev.yml", "operate-dev.yml"].flatMap((file) =>
        [...readFileSync(join(".github/workflows", file), "utf8").matchAll(/secrets\.(\w+)/g)].map((m) => m[1])),
    );
    expect([...names].sort()).toEqual(
      ["CF_ACCESS_CLIENT_ID", "CF_ACCESS_CLIENT_SECRET", "CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN", "DEV_APP_URL"],
    );
  });

  test("反映と、反映しない時の条件（15の2）", () => {
    const status = (failure: boolean) => ({ success: !failure, cancelled: false, failure });
    const run = (id: string, result: string, verified: string, sw = "on") =>
      Boolean(evaluate(deploy.jobs[id].if!, {
        needs: { verify: { result, outputs: { verified } } },
        vars: { DEV_DEPLOY: sw },
      }, status(result !== "success")));
    for (const result of ["success", "failure"]) {
      for (const verified of ["true", "false", ""]) {
        const ok = result === "success" && verified === "true";
        expect(run("deploy", result, verified)).toBe(ok);
        expect(run("not-deployed", result, verified)).toBe(!ok);
        for (const sw of ["", "off", "true"]) {
          expect(run("deploy", result, verified, sw)).toBe(false);
          expect(run("not-deployed", result, verified, sw)).toBe(false);
        }
      }
    }
    expect(deploy.jobs["not-deployed"].if).toContain("!cancelled()");
    expect(steps(deploy.jobs["not-deployed"]).at(-1)!.run).toContain("exit 1");
    const all = steps(deploy.jobs.deploy);
    const check = all.findIndex((step) => step.run?.includes("check-allowed"));
    const firstKey = all.findIndex((step) => /CLOUDFLARE_API_TOKEN|CF_ACCESS/.test(JSON.stringify(step.env ?? {})));
    expect(check).toBeGreaterThan(-1);
    expect(check).toBeLessThan(firstKey);
    expect(all[check].if).toBeUndefined();
  });

  test("verify と checks は変えていない", () => {
    expect(deploy.jobs.checks.uses).toBe("./.github/workflows/checks.yml");
    expect(steps(deploy.jobs.verify).at(-1)!.run).toBe("node scripts/verify-tree.mjs");
  });

  test("全部の手順に時間の上限があり、処理全体の上限はその合計より長い", () => {
    for (const workflow of [deploy, operate]) {
      for (const [id, job] of Object.entries(workflow.jobs)) {
        if (!job.steps || id === "verify" || id === "not-deployed") continue;
        for (const step of job.steps) expect(Number(step["timeout-minutes"]), `${id} ${step.name}`).toBeGreaterThan(0);
        const total = job.steps.reduce((sum, step) => sum + Number(step["timeout-minutes"]), 0);
        expect(Number(job["timeout-minutes"])).toBeGreaterThan(total);
      }
    }
    const limit = (name: string) => find(deploy.jobs.deploy, name).map((step) => Number(step["timeout-minutes"]));
    expect(limit("組み立てる")).toEqual([10]);
    expect(limit("鍵なしの確認（送る前）")).toEqual([4]);
    expect(limit("鍵なしの確認（見本）")).toEqual([7]);
    expect(limit("鍵なしの確認（反映の後）")).toEqual([4]);
    expect(limit("中身を反映する")).toEqual([5]);
    expect(limit("閉じたまま、見本に入れ替える")).toEqual([5]);
    expect(limit("鍵ありの確認")).toEqual([5]);
    expect(limit("閉じる")).toEqual([1]);
    expect(limit(CONFIRM)).toEqual([3, 3, 3]);
  });
});

type Row = [string, Scenario["file"], Partial<Scenario> & { interrupt: Interrupt }, Partial<World>, boolean, Content];

const ROWS: Row[] = [];
const row = (label: string, file: Scenario["file"], scenario: Row[2], start: Partial<World>, open: boolean, content: Content) =>
  ROWS.push([label, file, scenario, start, open, content]);
const at = (step: string, kind: Interrupt["kind"]) => ({ step, kind });
const D = "deploy-dev.yml";
const O = "operate-dev.yml";
const closedMode = { opens: false };
const rollback = { inputs: { action: "戻す", version: "1111111" } };
const verify = { inputs: { action: "確認", version: "abc1234" } };

for (const kind of ["fail", "cancel"] as const) {
  row(`反映・始める前・${kind}`, D, { interrupt: at("組み立てる", kind) }, {}, true, "前の版");
  row(`反映・問い合わせに失敗・${kind}`, D, { interrupt: at("開いているかを問い合わせる", kind) }, {}, true, "前の版");
  row(`反映・開いている画面の保護の確認中・${kind}`, D, { interrupt: at("鍵なしの確認（送る前）", kind) }, {}, false, "前の版");
  row(`反映・見本に入れ替える間・${kind}`, D, { interrupt: at("閉じたまま、見本に入れ替える", kind) }, { enabled: false }, false, "前の版");
  row(`反映・開ける間・${kind}`, D, { interrupt: at("開ける", kind) }, { enabled: false }, false, "見本");
  row(`反映・見本を確かめる間・${kind}`, D, { interrupt: at("鍵なしの確認（見本）", kind) }, { enabled: false }, false, "見本");
  row(`反映・後の鍵なしの確認中・${kind}`, D, { interrupt: at("鍵なしの確認（反映の後）", kind) }, {}, false, "新しい版");
  row(`反映・鍵ありの確認中・${kind}`, D, { interrupt: at("鍵ありの確認", kind) }, {}, true, "新しい版");
  row(`閉じる反映・命令の前・${kind}`, D, { ...closedMode, interrupt: at("組み立てる", kind) }, {}, true, "前の版");
  row(`閉じる反映・命令の間・${kind}`, D, { ...closedMode, interrupt: at("閉じる（中身を送る前）", kind) }, {}, false, "前の版");
  row(`閉じる反映・確かめる前・${kind}`, D, { ...closedMode, interrupt: at(CONFIRM, kind) }, {}, false, "前の版");
  row(`閉じる反映・中身を送る間・${kind}`, D, { ...closedMode, interrupt: at("中身を送る（閉じたまま）", kind) }, {}, false, "前の版");
  row(`戻す・始める前・${kind}`, O, { ...rollback, interrupt: at("戻す版を探す", kind) }, {}, true, "前の版");
  row(`戻す・前の保護の確認中・${kind}`, O, { ...rollback, interrupt: at("鍵なしの確認（戻す前）", kind) }, {}, false, "前の版");
  row(`戻す・後の鍵なしの確認中・${kind}`, O, { ...rollback, interrupt: at("鍵なしの確認（戻した後）", kind) }, {}, false, "戻した版");
  row(`戻す・鍵ありの確認中・${kind}`, O, { ...rollback, interrupt: at("鍵ありの確認", kind) }, {}, true, "戻した版");
  row(`確認・始める前・${kind}`, O, { ...verify, interrupt: at("開いているかを問い合わせる", kind) }, {}, true, "前の版");
  row(`確認・鍵なしの確認中・${kind}`, O, { ...verify, interrupt: at("鍵なしの確認", kind) }, {}, false, "前の版");
  row(`確認・鍵ありの確認中・${kind}`, O, { ...verify, interrupt: at("鍵ありの確認", kind) }, {}, true, "前の版");
}
// 中身を送る間、戻す間：失敗なら鍵なしの確認が合格で開けたまま、取りやめならすぐ閉じる
row("反映・中身を反映する間に失敗", D, { interrupt: at("中身を反映する", "fail") }, {}, true, "前の版");
row("反映・中身を反映する間に取りやめ", D, { interrupt: at("中身を反映する", "cancel") }, {}, false, "前の版");
row("戻す・戻す間に失敗", O, { ...rollback, interrupt: at("前の版に戻す", "fail") }, {}, true, "前の版");
row("戻す・戻す間に取りやめ", O, { ...rollback, interrupt: at("前の版に戻す", "cancel") }, {}, false, "前の版");
// 反映（戻す）が終わり、後の確認が始まる前の取りやめ：確かめずに、すぐ閉じる
row("反映・反映の直後に取りやめ", D, { interrupt: at("鍵なしの確認（反映の後）", "cancel-before") }, {}, false, "新しい版");
row("戻す・戻した直後に取りやめ", O, { ...rollback, interrupt: at("鍵なしの確認（戻した後）", "cancel-before") }, {}, false, "戻した版");
// 閉じる操作は、どこで止まっても、もう一度閉じる
const close = { inputs: { action: "閉じる", version: "" } };
for (const kind of ["fail", "cancel", "crash"] as const) {
  row(`閉じる操作・準備で${kind}`, O, { ...close, interrupt: at("部品を入れる", kind) }, {}, false, "前の版");
  row(`閉じる操作・確かめる時に${kind}`, O, { ...close, interrupt: at(CONFIRM, kind) }, {}, false, "前の版");
}

describe("途中で止まった時に、画面に出ている物（6章の表）", () => {
  test.each(ROWS)("%s", async (_label, file, scenario, start, open, content) => {
    const world = makeWorld(start);
    const interrupt = { ...scenario.interrupt };
    await simulate({ file, world, ...scenario, interrupt });
    expect(interrupt.done, "止める手順が動いた").toBe(true);
    expect({ open: world.enabled, content: world.content }).toEqual({ open, content });
  }, 60_000);

  test("閉じる反映は、閉じたと確かめた後に止まっても、閉じたまま", async () => {
    const world = makeWorld();
    await simulate({ file: D, world, opens: false, interrupt: { step: "中身を送る（閉じたまま）", kind: "crash" } });
    expect(world.enabled).toBe(false);
  });

  test.each(["鍵なしの確認（反映の後）", "鍵ありの確認", "組み立てる"])("機械が落ちて結果が渡らない時は、別の機械が閉じる（%s）", async (step) => {
    const world = makeWorld();
    const simulation = await simulate({ file: D, world, interrupt: { step, kind: "crash" } });
    expect(ran(simulation, "close-if-needed")).toContain(CONFIRM);
    expect(world.enabled).toBe(false);
  }, 60_000);

  test("処理が始まる前の取りやめでも、結果が渡らないので別の機械が閉じる", async () => {
    const world = makeWorld();
    await simulate({ file: D, world, interrupt: { step: "アドレスを伏せ字に登録する", kind: "cancel-before" } });
    expect(world.enabled).toBe(false);
  });
});

describe("ふだんの流れ", () => {
  test("開いている時：確かめてから送り、もう一度確かめる。閉じる手順は飛ばす", async () => {
    const world = makeWorld();
    const simulation = await simulate({ file: D, world });
    expect(simulation.jobs.deploy).toEqual({ result: "success", outputs: { result: "合格" } });
    expect(simulation.jobs["close-if-needed"].result).toBe("skipped");
    expect(ran(simulation)).not.toContain("閉じる");
    expect(world.commands).toEqual(["opennextjs-cloudflare deploy --config wrangler.jsonc --tag v-abc1234 --message v-abc1234"]);
    expect(world.screenChecks).toBe(1);
  }, 60_000);

  test("閉じている時：見本 → 開ける → 鍵なしの確認 → 反映の順", async () => {
    const world = makeWorld({ enabled: false });
    const simulation = await simulate({ file: D, world });
    expect(world.commands).toEqual([
      "wrangler deploy --config wrangler.probe.jsonc --tag probe",
      "wrangler triggers deploy --config wrangler.jsonc",
      "opennextjs-cloudflare deploy --config wrangler.jsonc --tag v-abc1234 --message v-abc1234",
    ]);
    expect(ran(simulation)).toContain("行き渡るまで30秒待つ");
    expect(simulation.jobs.deploy.outputs.result).toBe("合格");
  }, 60_000);

  test("「閉じる」の指定：閉じる → 確かめる → 送る → 確かめる。見本は開けない", async () => {
    const world = makeWorld();
    const simulation = await simulate({ file: D, world, opens: false });
    const names = ran(simulation, "deploy");
    const order = ["閉じる（中身を送る前）", CONFIRM, "中身を送る（閉じたまま）", CONFIRM];
    expect(names.filter((name) => order.includes(name))).toEqual(order);
    expect(world.commands.some((line) => line.includes("probe"))).toBe(false);
    expect(simulation.jobs.deploy).toEqual({ result: "success", outputs: { result: "閉じた" } });
    expect(world.enabled).toBe(false);
  }, 60_000);

  test("閉じたと確かめられなければ、中身を送らない", async () => {
    const world = makeWorld();
    await simulate({ file: D, world, opens: false, interrupt: { step: CONFIRM, kind: "fail" } });
    expect(world.commands.some((line) => line.startsWith("opennextjs"))).toBe(false);
  }, 60_000);

  test.each([true, false])("版ごとの別アドレスが有効なら、中身を送らずに閉じて失敗（workers.dev %s）（14）", async (enabled) => {
    const world = makeWorld({ enabled, previews: true });
    const simulation = await simulate({ file: D, world });
    expect(world.commands).toEqual(["wrangler triggers deploy --config wrangler.closed.jsonc"]);
    expect(simulation.jobs.deploy.result).toBe("failure");
    expect([world.enabled, world.previews]).toEqual([false, false]);
  }, 60_000);

  test("保護が外れていれば、中身を送らずに閉じる", async () => {
    const world = makeWorld({ protectedByAccess: false });
    const simulation = await simulate({ file: D, world });
    expect(world.content).toBe("前の版");
    expect(world.enabled).toBe(false);
    expect(simulation.jobs.deploy.result).toBe("failure");
    expect(simulation.jobs["close-if-needed"].result).toBe("skipped");
  }, 60_000);

  test("古い実行のやり直しは、何も触らない", async () => {
    const world = makeWorld({ headSha: "f".repeat(40) });
    const simulation = await simulate({ file: D, world });
    expect(world.commands).toEqual([]);
    expect(world.enabled).toBe(true);
    expect(simulation.jobs["close-if-needed"].result).toBe("skipped");
    expect(simulation.log.join("\n")).toContain("今の本流の先頭と違う");
  }, 60_000);

  test.each([
    ["閉じる", "", true, "success", false],
    ["閉じる", "", false, "success", false],
    ["戻す", "1111111", true, "success", true],
    ["戻す", "12345", true, "failure", true],
    ["戻す", "0000000", true, "failure", true],
    ["戻す", "1111111", false, "failure", false],
    ["確認", "abc1234", true, "success", true],
    ["確認", "abc1234", false, "failure", false],
  ])("手動の「%s」（版「%s」、始めに開いている=%s）", async (action, version, enabled, result, open) => {
    const world = makeWorld({ enabled });
    const simulation = await simulate({ file: O, world, inputs: { action, version } });
    expect(simulation.jobs.operate.result).toBe(result);
    expect(world.enabled).toBe(open);
    expect(simulation.jobs["close-if-needed"].result).toBe("skipped");
    if (action !== "閉じる") expect(ran(simulation)).not.toContain("閉じる");
  }, 60_000);
});
