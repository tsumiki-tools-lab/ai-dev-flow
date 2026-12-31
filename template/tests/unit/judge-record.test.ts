import { describe, expect, test } from "vitest";
import { judgeRecords } from "../../scripts/judge-record.mjs";

const TREE_HASH = "a".repeat(40);
const OTHER_TREE_HASH = "b".repeat(40);
const RUN_URL = "https://github.com/example/example/actions/runs/1";

function makeRecord({ artifact = {}, run = {} } = {}) {
  return {
    artifact: { name: `verified-tree-${TREE_HASH}`, expired: false, ...artifact },
    run: {
      event: "pull_request",
      path: ".github/workflows/ci.yml",
      status: "completed",
      conclusion: "success",
      html_url: RUN_URL,
      ...run,
    },
  };
}

const rejected: [string, ReturnType<typeof makeRecord>][] = [
  ["違うツリー番号の記録", makeRecord({ artifact: { name: `verified-tree-${OTHER_TREE_HASH}` } })],
  ["期限切れ", makeRecord({ artifact: { expired: true } })],
  ["push の実行", makeRecord({ run: { event: "push" } })],
  ["別のファイルの実行", makeRecord({ run: { path: ".github/workflows/other.yml" } })],
  ["失敗", makeRecord({ run: { conclusion: "failure" } })],
  ["実行中", makeRecord({ run: { status: "in_progress", conclusion: null } })],
];

describe("judgeRecords", () => {
  test("全条件を満たす記録は認め、根拠の実行を返す", () => {
    const judgement = judgeRecords([makeRecord()], TREE_HASH);
    expect(judgement.verified).toBe(true);
    expect(judgement.runUrl).toBe(RUN_URL);
  });

  test("path の @ 以降は除いて比べる", () => {
    const record = makeRecord({ run: { path: ".github/workflows/ci.yml@refs/pull/1/merge" } });
    expect(judgeRecords([record], TREE_HASH).verified).toBe(true);
  });

  test.each(rejected)("%s は認めない", (_label, record) => {
    const judgement = judgeRecords([record], TREE_HASH);
    expect(judgement.verified).toBe(false);
    expect(judgement.runUrl).toBeNull();
  });

  test("記録0件は認めない", () => {
    expect(judgeRecords([], TREE_HASH).verified).toBe(false);
  });

  test("認めない物と認める物が混ざる時は認める", () => {
    const records = [...rejected.map(([, record]) => record), makeRecord()];
    expect(judgeRecords(records, TREE_HASH).verified).toBe(true);
  });
});
