// 自動テスト15(1)：反映してよい条件。もとになる設計：docs/features/反映とログイン.md（3章、11章）
import { describe, expect, test } from "vitest";
import { judgeDeployAllowed } from "../../scripts/judge-deploy-allowed.mjs";

const RUN_SHA = "a".repeat(40);
const OTHER_SHA = "b".repeat(40);

const verifiedValues = ["true", "false", "", "yes"];
const heads: [string, string | null][] = [
  ["この実行と同じ", RUN_SHA],
  ["違う", OTHER_SHA],
  ["問い合わせに失敗", null],
];

describe("反映してよいかの判定", () => {
  const cases = verifiedValues.flatMap((verified) =>
    heads.map(([label, headSha]) => [verified, label, headSha] as const),
  );

  test.each(cases)("照合の結果「%s」、本流の先頭が%s", (verified, _label, headSha) => {
    const judgement = judgeDeployAllowed({ verified, runSha: RUN_SHA, headSha });
    expect(judgement.allowed).toBe(verified === "true" && headSha === RUN_SHA);
    expect(judgement.reason).not.toBe("");
  });

  test("古い実行のやり直しは、今の本流の先頭と違うと出る", () => {
    const judgement = judgeDeployAllowed({ verified: "true", runSha: RUN_SHA, headSha: OTHER_SHA });
    expect(judgement.reason).toContain("今の本流の先頭と違う");
  });

  test("番号が空どうしでは反映しない", () => {
    expect(judgeDeployAllowed({ verified: "true", runSha: "", headSha: "" }).allowed).toBe(false);
  });
});
