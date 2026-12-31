// 自動テスト8：登録したアドレスの形。もとになる設計：docs/features/反映とログイン.md（5章、11章）
import { describe, expect, test } from "vitest";
import { isRegisteredAppUrl } from "../../scripts/judge-app-url.mjs";

describe("登録したアドレスの形", () => {
  test("正しい物は認める", () => {
    expect(isRegisteredAppUrl("https://app-starter-dev.example-1.workers.dev")).toBe(true);
  });

  test.each([
    ["http", "http://app-starter-dev.example.workers.dev"],
    ["別の名前", "https://other-app.example.workers.dev"],
    ["最後に /", "https://app-starter-dev.example.workers.dev/"],
    ["改行", "https://app-starter-dev.example.workers.dev\n"],
    ["後ろに空白", "https://app-starter-dev.example.workers.dev "],
    ["example.com で終わる", "https://app-starter-dev.example.workers.dev.example.com"],
    ["名前が2つ", "https://app-starter-dev.a.b.workers.dev"],
    ["大文字", "https://app-starter-dev.Example.workers.dev"],
    ["名前がない", "https://app-starter-dev..workers.dev"],
    ["空", ""],
  ])("%s は認めない", (_label, value) => {
    expect(isRegisteredAppUrl(value)).toBe(false);
  });

  test("値がない時も認めない", () => {
    expect(isRegisteredAppUrl(undefined)).toBe(false);
  });
});
