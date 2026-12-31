// 自動テスト5（伏せ字）。値は全部、架空の物。もとになる設計：docs/features/反映とログイン.md（11章、12章）
import { describe, expect, test } from "vitest";
import { redact } from "../../scripts/redact.mjs";

const secrets = [
  "fake-api-token-0000",
  "0123456789abcdef0123456789abcdef",
  "https://app-starter-dev.fake-name.workers.dev",
  "fake-client-id.access",
  "fake-client-secret-9999",
];

export const WRANGLER_SAMPLE = [
  "Uploaded app-starter-dev (3.21 sec)",
  "Deployed app-starter-dev triggers (1.02 sec)",
  "  https://app-starter-dev.fake-name.workers.dev",
  "  app-starter-dev.fake-name.workers.dev",
  "  https://1a2b3c4d-app-starter-dev.another-name.workers.dev/path",
  "Author: fake.person+x@example.co.jp",
  "account 0123456789abcdef0123456789abcdef token fake-api-token-0000",
  "CF-Access-Client-Id: fake-client-id.access",
  "CF-Access-Client-Secret: fake-client-secret-9999",
].join("\n");

export const LOGIN_SAMPLE = [
  "302 https://fake-team.cloudflareaccess.com/cdn-cgi/access/login/app-starter-dev?kid=LONGTAIL&meta=LONGTAIL2&redirect_url=%2F",
  'at "fake-team.cloudflareaccess.com/cdn-cgi/access/login/x?kid=LONGTAIL3" end',
  "host fake-team.cloudflareaccess.com.",
  "HTTPS://Fake-Team.CloudflareAccess.com/LONGTAIL4",
].join("\n");

const FORBIDDEN = [
  "fake-api-token",
  "0123456789abcdef",
  "fake-name",
  "another-name",
  ".workers.dev",
  "fake.person",
  "example.co.jp",
  "fake-client",
  "fake-team",
  "Fake-Team",
  "cloudflareaccess",
  "LONGTAIL",
  "kid=",
  "/cdn-cgi/access",
];

describe("伏せ字", () => {
  test.each([
    ["wranglerの出力", WRANGLER_SAMPLE],
    ["ログインの画面のアドレス", LOGIN_SAMPLE],
    ["版の一覧（壊れた物）", '[{"metadata":{"author_email":"fake.person@example.co.jp"'],
  ])("%s に、値が残らない", (_label, sample) => {
    const masked = redact(sample, secrets);
    for (const value of FORBIDDEN) expect(masked.toLowerCase()).not.toContain(value.toLowerCase());
  });

  test("登録した値を知らなくても、形で伏せる", () => {
    const masked = redact(`${WRANGLER_SAMPLE}\n${LOGIN_SAMPLE}`);
    for (const value of ["fake-name", "another-name", "fake.person", "fake-team", "LONGTAIL", "0123456789abcdef"]) {
      expect(masked).not.toContain(value);
    }
  });

  test("ふつうの文、部品の名前、版の番号は残す", () => {
    const text = "wrangler@4.176.0 @opennextjs/cloudflare 版 v-abc1234 " + "a".repeat(40);
    expect(redact(text, secrets)).toBe(text);
  });
});

// 新しい形の鍵の見本（架空）。本物と見分けがつかないので、始まりと続きは、ここでつないで作る
const KEY_PREFIXES = ["cfast_", "cfat_", "cfut_"];
const KEY_TAIL = "Zq7Xw2Kp".repeat(6); // 英数字48文字
const HEX_IN_TAIL = "ZqXw" + "0123456789abcdef".repeat(2) + "ZqXwZqXwZqXw"; // 途中に32桁の並びがある48文字

describe("新しい形の鍵（登録していない値）", () => {
  test.each(KEY_PREFIXES)("%s の鍵は、始まりも続きも残らず、前後の文は残る", (prefix) => {
    expect(redact(`前の文 ${prefix + KEY_TAIL} 後の文`)).toBe("前の文 [伏せ字] 後の文");
  });

  test.each(KEY_PREFIXES)("%s の続きに32桁の並びがあっても、残りが出ない", (prefix) => {
    expect(redact(`token="${prefix + HEX_IN_TAIL}" end`)).toBe('token="[伏せ字]" end');
  });

  test("大文字と小文字は区別しない", () => {
    expect(redact(`key ${"cfast_".toUpperCase() + KEY_TAIL}.`)).toBe("key [伏せ字].");
  });

  test("鍵でない文は、1文字も変わらない", () => {
    const text = `cfast_ だけ、cfat_ と cfut_ も。版 ${"0123456789".repeat(4)} と v-abc1234`;
    expect(redact(text, secrets)).toBe(text);
  });
});
