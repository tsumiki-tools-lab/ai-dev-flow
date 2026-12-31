import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";

test("GitHubへの問い合わせに失敗したら verified=false を出し、正常に終わる", () => {
  const directory = mkdtempSync(join(tmpdir(), "verify-tree-"));
  const outputPath = join(directory, "output.txt");
  try {
    // 正常に終わらなければ execFileSync が例外を投げ、このテストは失敗する
    const log = execFileSync(process.execPath, ["scripts/verify-tree.mjs"], {
      encoding: "utf8",
      env: {
        ...process.env,
        GITHUB_API_URL: "http://127.0.0.1:1", // つながらない宛先
        GITHUB_REPOSITORY: "example/example",
        GITHUB_TOKEN: "",
        GITHUB_OUTPUT: outputPath,
        GITHUB_STEP_SUMMARY: "",
      },
    });
    expect(readFileSync(outputPath, "utf8")).toBe("verified=false\n");
    expect(log).toContain("確かめられませんでした: fetch failed");
  } finally {
    rmSync(directory, { recursive: true });
  }
});
