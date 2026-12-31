// 自動テスト5、11、12、14、16と、手順の部品の決まり。通信と道具は代わりの物にする。値は全部、架空の物。
// もとになる設計：docs/features/反映とログイン.md（3章、5章、7章、11章、12章）
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { runCommand } from "../../scripts/steps.mjs";
import { FAKE, fakeFetch, fakeRun, makeWorld, type World } from "./helpers/fakes";
import { fakeConfig } from "./helpers/workflow";

let temp: string;
let lines: string[];

beforeEach(() => {
  temp = mkdtempSync(join(tmpdir(), "steps-"));
  lines = [];
});
afterEach(() => rmSync(temp, { recursive: true, force: true }));

const recordPath = () => join(temp, "check-result.txt");
const record = () => readFileSync(recordPath(), "utf8");
const setRecord = (value: string) => writeFileSync(recordPath(), value);
const outputs = () => readFileSync(join(temp, "output.txt"), "utf8");

function baseEnv(extra: Record<string, string> = {}) {
  return {
    RUNNER_TEMP: temp,
    GITHUB_OUTPUT: join(temp, "output.txt"),
    GITHUB_SHA: FAKE.sha,
    CLOUDFLARE_API_TOKEN: FAKE.token,
    CLOUDFLARE_ACCOUNT_ID: FAKE.accountId,
    DEV_APP_URL: FAKE.appUrl,
    ...extra,
  };
}

type Extra = {
  env?: Record<string, string>;
  run?: (tool: string, args: string[]) => Promise<{ ok: boolean; output: string; stdout?: string }>;
  fetch?: typeof fetch;
};

function command(world: World, line: string, extra: Extra = {}) {
  const [name, ...args] = line.split(" ");
  return runCommand(name, args, {
    env: baseEnv(extra.env),
    run: extra.run ?? fakeRun(world, true),
    fetch: extra.fetch ?? fakeFetch(world),
    wait: async () => {},
    log: (text: string) => lines.push(text),
    readConfig: () => fakeConfig(true),
    checkScreen: async () => ({ ok: true, reason: "" }),
  });
}

const CLOSE = "wrangler triggers deploy --config wrangler.closed.jsonc";

describe("閉じる命令と、閉じたことの確かめ（11）", () => {
  test.each([
    ["手動の「閉じる」（版は空欄、結果は空）", null],
    ["自動で閉じる（見えてしまう）", "見えてしまう"],
  ])("%s：アドレスの登録が違っても命令は出て、「閉じたと確かめられない」で失敗", async (_label, before) => {
    const world = makeWorld();
    const env = { DEV_APP_URL: "https://wrong.example.com/", VERSION: "" };
    if (before) setRecord(before);
    expect(await command(world, "close", { env })).toBe(0);
    expect(world.commands).toEqual([CLOSE]);
    expect(await command(world, "verify-closed", { env })).toBe(1);
    expect(record()).toBe("閉じたと確かめられない");
    expect(lines.join("\n")).not.toContain("wrong.example.com");
  });

  test("閉じる命令は、5秒おきに3回まで試す", async () => {
    let calls = 0;
    const waits: number[] = [];
    const code = await runCommand("close", [], {
      env: baseEnv(),
      run: async () => ({ ok: ++calls > 99, output: "" }),
      wait: async (ms: number) => void waits.push(ms),
      log: () => {},
    });
    expect(code).toBe(1);
    expect(calls).toBe(3);
    expect(waits).toEqual([5_000, 5_000]);
  });

  test("閉じていて200番台でなければ「閉じた」と書く", async () => {
    const world = makeWorld({ enabled: false });
    expect(await command(world, "verify-closed")).toBe(0);
    expect(record()).toBe("閉じた");
  });

  test.each([
    ["workers.dev が有効のまま", { enabled: true }],
    ["版ごとの別アドレスが有効", { enabled: false, previews: true }],
  ])("%s なら「閉じた」と書かない", async (_label, state) => {
    expect(await command(makeWorld(state), "verify-closed")).toBe(1);
    expect(record()).toBe("閉じたと確かめられない");
  });
});

describe("確認の結果は、次の操作の前に「確認中」にする（12）", () => {
  const stale = ["始める前", "合格", "送る前の合格"];

  /** 通信か道具を呼んだ時点の結果を控えてから、そこで落ちる。 */
  async function crashAt(world: World, line: string, when: (call: string) => boolean) {
    let remaining: string | null = null;
    const stop = (call: string) => {
      if (!when(call) || remaining !== null) return;
      remaining = record();
      throw new Error("crash");
    };
    const run = fakeRun(world, true);
    const fetch = fakeFetch(world);
    await command(world, line, {
      run: async (tool, args) => (stop([tool, ...args].join(" ")), run(tool, args)),
      fetch: async (url) => (stop(String(url)), fetch(url)),
    });
    return remaining;
  }

  test.each(stale)("前の結果が「%s」でも残らない", async (before) => {
    const cases: [World, string, (call: string) => boolean][] = [
      // 問い合わせの直後（見本に入れ替える前）
      [makeWorld({ enabled: false }), "query-state deploy", () => false],
      // 鍵なしの確認を始めた直後（開けた直後を含む）
      [makeWorld(), "check-no-key final", (call) => call.startsWith("https://app-starter-dev.")],
      [makeWorld(), "check-no-key probe", (call) => call.startsWith("https://app-starter-dev.")],
      // 「閉じる」での反映の、閉じる命令の間と、中身を送る間
      [makeWorld(), "close-before-send", (call) => call === CLOSE],
      [makeWorld(), "deploy-content closed", (call) => call.startsWith("opennextjs-cloudflare")],
    ];
    for (const [world, line, when] of cases) {
      setRecord(before);
      const remaining = await crashAt(world, line, when);
      expect(remaining ?? record(), line).toBe("確認中");
    }
  });

  test.each(["query-state deploy", "query-state rollback", "query-state verify"])("%s：想定外と分かった直後は「確認中」", async (line) => {
    setRecord("始める前");
    expect(await command(makeWorld({ previews: true }), line)).toBe(1);
    expect(record()).toBe("確認中");
    expect(lines.join("\n")).toContain("版ごとの別アドレスが有効だった");
  });

  test.each([
    ["query-state rollback", "閉じています。先に反映で開けてください"],
    ["query-state verify", "閉じています"],
  ])("%s：閉じていれば、書き換えずに止める", async (line, message) => {
    setRecord("始める前");
    const world = makeWorld({ enabled: false });
    expect(await command(world, line)).toBe(1);
    expect(record()).toBe("始める前");
    expect(world.commands).toEqual([]);
    expect(lines.join("\n")).toContain(message);
  });

  test("問い合わせに失敗した時は、「始める前」のまま", async () => {
    setRecord("始める前");
    const code = await command(makeWorld(), "query-state deploy", { fetch: async () => new Response("x", { status: 403 }) });
    expect(code).toBe(1);
    expect(record()).toBe("始める前");
  });

  test("結果を書けなければ、次の操作をせずに失敗する", async () => {
    const world = makeWorld();
    const code = await command(world, "close-before-send", { env: { RUNNER_TEMP: join(temp, "no-such-dir") } });
    expect(code).toBe(1);
    expect(world.commands).toEqual([]);
  });
});

describe("中身を送る前の守り", () => {
  test.each(["確認中", "合格", "始める前", "見えてしまう"])("結果が「%s」なら、開ける時の中身は送らない", async (before) => {
    const world = makeWorld();
    setRecord(before);
    expect(await command(world, "deploy-content open")).toBe(1);
    expect(await command(world, "rollback", { env: { VERSION_ID: "id-older" } })).toBe(1);
    expect(world.commands).toEqual([]);
  });

  test("保護を確かめた後は、版の印を付けて送る", async () => {
    const world = makeWorld();
    setRecord("送る前の合格");
    expect(await command(world, "deploy-content open")).toBe(0);
    expect(world.commands).toEqual(["opennextjs-cloudflare deploy --config wrangler.jsonc --tag v-abc1234 --message v-abc1234"]);
  });

  test("見本は閉じたまま入れ、開けるのはアプリの設定で行う", async () => {
    const world = makeWorld({ enabled: false });
    await command(world, "upload-probe");
    await command(world, "open-address");
    expect(world.commands).toEqual([
      "wrangler deploy --config wrangler.probe.jsonc --tag probe",
      "wrangler triggers deploy --config wrangler.jsonc",
    ]);
  });

  test("送る前と後の確認の合格は、違う名前で書く", async () => {
    await command(makeWorld(), "check-no-key before-send");
    expect(record()).toBe("送る前の合格");
    await command(makeWorld(), "check-no-key final");
    expect(record()).toBe("合格");
  });

  test("アドレスの登録が違えば、通信せずに止まり、値を出さない（8）", async () => {
    let calls = 0;
    const code = await command(makeWorld(), "check-no-key final", {
      env: { DEV_APP_URL: "https://app-starter-dev.fake-name.workers.dev/" },
      fetch: async () => (calls++, new Response()),
    });
    expect(code).toBe(1);
    expect(calls).toBe(0);
    expect(lines.join("\n")).toContain("アドレスの登録が違います");
    expect(lines.join("\n")).not.toContain("fake-name");
  });
});

describe("戻す版の選び方（16）", () => {
  const item = (id: string, day: number) => ({
    id,
    annotations: { "workers/tag": "v-abc1234" },
    metadata: { created_on: `2026-12-0${day}T00:00:00Z`, author_email: "fake.person@example.co.jp" },
  });
  const env = { VERSION: "abc1234" };

  test("ない版は、戻す命令も閉じる命令も出さずに失敗する", async () => {
    const world = makeWorld();
    expect(await command(world, "find-version", { env })).toBe(1);
    expect(world.commands).toEqual(["wrangler versions list --json --config wrangler.jsonc"]);
    expect(lines.join("\n")).not.toContain("fake.person");
  });

  test.each([
    ["1つだけ", [item("only", 1)], "only"],
    ["新しい方が先", [item("newer", 2), item("older", 1)], "newer"],
    ["新しい方が後", [item("older", 1), item("newer", 2)], "newer"],
  ])("%s → その版で、戻す命令が1度だけ出る", async (_label, versions, id) => {
    const world = makeWorld({ versions });
    expect(await command(world, "find-version", { env })).toBe(0);
    expect(outputs()).toContain(`version_id=${id}\n`);
    setRecord("送る前の合格");
    expect(await command(world, "rollback", { env: { VERSION_ID: id } })).toBe(0);
    expect(world.commands.filter((line) => line.startsWith("wrangler rollback"))).toEqual([
      `wrangler rollback ${id} --yes --config wrangler.jsonc`,
    ]);
    expect(lines.join("\n")).not.toContain("fake.person");
  });
});

describe("失敗の時に出る文（5）", () => {
  const bad = [
    `Error at https://app-starter-dev.fake-name.workers.dev and app-starter-dev.fake-name.workers.dev`,
    "author fake.person@example.co.jp token fake-api-token-0000 account 0123456789abcdef0123456789abcdef",
    FAKE.login,
    "fake-team.cloudflareaccess.com/cdn-cgi/access/login/x?kid=LONGTAIL2",
  ].join("\n");
  const clean = () => {
    const text = lines.join("\n");
    for (const value of ["fake-name", "fake.person", "fake-api-token", "0123456789abcdef", "fake-team", "LONGTAIL"]) {
      expect(text).not.toContain(value);
    }
    expect(text).not.toBe("");
  };

  test.each(["upload-probe", "open-address", "close", "deploy-content closed"])("%s が失敗しても、伏せ字で出す", async (line) => {
    expect(await command(makeWorld(), line, { run: async () => ({ ok: false, output: bad }) })).toBe(1);
    clean();
  });

  test("道具が例外を投げても、伏せ字で出す", async () => {
    const code = await command(makeWorld(), "upload-probe", { run: async () => Promise.reject(new Error(bad)) });
    expect(code).toBe(1);
    clean();
  });

  test.each([
    ["失敗した", { ok: false, output: '[{"metadata":{"author_email":"fake.person@example.co.jp"}}]' }],
    ["形が壊れている", { ok: true, output: "", stdout: '[{"metadata":{"author_email":"fake.person@example.co.jp"' }],
  ])("版の一覧が%s時は、一覧を出さない", async (_label, result) => {
    expect(await command(makeWorld(), "find-version", { env: { VERSION: "abc1234" }, run: async () => result })).toBe(1);
    expect(lines.join("\n")).not.toContain("author_email");
    expect(lines.join("\n")).not.toContain("fake.person");
  });
});

describe("版の入力（操作の前の点検）", () => {
  test.each(["", "abc12345", "ABC1234"])("「%s」は止める", async (version) => {
    expect(await command(makeWorld(), "check-operate-input", { env: { VERSION: version } })).toBe(1);
  });

  test("版の7桁とアドレスの形がよければ通る", async () => {
    expect(await command(makeWorld(), "check-operate-input", { env: { VERSION: "abc1234" } })).toBe(0);
  });
});
