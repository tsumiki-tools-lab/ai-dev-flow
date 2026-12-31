// 自動テスト7、16（選び方）：版の印と、戻す版の選び方。もとになる設計：docs/features/反映とログイン.md（7章、11章、12章）
import { describe, expect, test } from "vitest";
import { findVersionByTag, isShortVersion, versionTag } from "../../scripts/judge-version.mjs";

const item = (id: string, tag: string | undefined, createdOn: string) => ({
  id,
  annotations: tag === undefined ? undefined : { "workers/tag": tag },
  metadata: { created_on: createdOn, author_email: "someone@example.com" },
});

describe("版の印", () => {
  const versions = ["abc1234", "12345e6", "0012345", "1234567"];

  test.each(versions)("%s の印を一覧から見つける（本物の道具に通す確かめは deploy-tool.test.ts）", (version) => {
    expect(versionTag(version)).toBe(`v-${version}`);
    const list = versions.map((other, index) => item(`id-${other}`, versionTag(other), `2026-12-0${index + 1}T00:00:00Z`));
    expect(findVersionByTag(list, version)).toBe(`id-${version}`);
  });

  test.each(["", "abc123", "abc12345", "ABC1234", "abc123g", "abc1234\n"])("「%s」は版の7桁でない", (value) => {
    expect(isShortVersion(value)).toBe(false);
  });
});

describe("戻す版の選び方", () => {
  const older = item("older", "v-abc1234", "2026-12-01T00:00:00.000Z");
  const newer = item("newer", "v-abc1234", "2026-12-02T00:00:00.000Z");
  const other = item("other", "v-9999999", "2026-12-03T00:00:00.000Z");
  const probe = item("probe", "probe", "2026-12-04T00:00:00.000Z");
  const untagged = item("untagged", undefined, "2026-12-05T00:00:00.000Z");

  test("ない版は null", () => {
    expect(findVersionByTag([other, probe, untagged], "abc1234")).toBeNull();
  });

  test("1つだけならその版", () => {
    expect(findVersionByTag([other, older], "abc1234")).toBe("older");
  });

  test.each([
    ["新しい方が先", [newer, older]],
    ["新しい方が後", [older, newer]],
  ])("同じ版が2つ（%s）なら、作られた日時が新しい方", (_label, list) => {
    expect(findVersionByTag([other, ...list, probe], "abc1234")).toBe("newer");
  });

  test.each([
    ["一覧でない", { items: [] }],
    ["番号がない", [{ annotations: { "workers/tag": "v-abc1234" }, metadata: { created_on: "2026-12-01T00:00:00Z" } }]],
    ["日時がない", [{ id: "x", annotations: { "workers/tag": "v-abc1234" } }]],
  ])("形が壊れた一覧（%s）は、中身を出さずに失敗する", (_label, list) => {
    expect(() => findVersionByTag(list, "abc1234")).toThrowError("版の一覧を読めませんでした");
  });
});
