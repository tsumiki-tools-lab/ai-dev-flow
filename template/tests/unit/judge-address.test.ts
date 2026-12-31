// 自動テスト2（例の4つ）と14：今の状態、「閉じた」、鍵なしの確認の判定。
// もとになる設計：docs/features/反映とログイン.md（3章、5章、11章）
import { describe, expect, test } from "vitest";
import {
  isSentToLogin,
  judgeAddressState,
  judgeClosed,
  judgeNoKeyRounds,
  teamNameOf,
} from "../../scripts/judge-address.mjs";

const LOGIN = "https://fake-team.cloudflareaccess.com/cdn-cgi/access/login/app-starter-dev?kid=x";

describe("今の状態（3章の表）", () => {
  test.each([
    [true, false, "open"],
    [false, false, "closed"],
    [false, true, "unexpected"],
    [true, true, "unexpected"],
  ])("workers.dev %s、版ごとの別アドレス %s → %s", (enabled, previews, expected) => {
    expect(judgeAddressState({ enabled, previews_enabled: previews })).toBe(expected);
  });

  test.each([
    ["workers.dev の値がない", { previews_enabled: false }],
    ["版ごとの値がない", { enabled: false }],
    ["両方ない", {}],
    ["読めない（文字）", { enabled: "false", previews_enabled: "false" }],
    ["読めない（null）", null],
  ])("%s は問い合わせの失敗", (_label, subdomain) => {
    expect(judgeAddressState(subdomain)).toBe("unreadable");
  });
});

describe("「閉じた」の判定（3章の例）", () => {
  const off = { enabled: false, previews_enabled: false };
  test.each([
    [off, [404, 404, 404], true, 3],
    [off, [404, 200, 404, 404, 404], true, 5],
    [off, [404, 404, 200, 404, 404, 200], false, 6],
    [{ enabled: true, previews_enabled: false }, [404, 404, 404], false, null],
    [{ enabled: false, previews_enabled: true }, [404, 404, 404], false, null],
    [{ enabled: false }, [404, 404, 404], false, null],
    [null, [404, 404, 404], false, null],
    [off, [null, null, null], true, 3],
  ])("%j %j", (subdomain, statuses, closed, decidedAt) => {
    const judgement = judgeClosed(subdomain, statuses);
    expect(judgement.closed).toBe(closed);
    if (decidedAt !== null) expect(judgement.attempts).toBe(decidedAt);
  });

  test("302（ログインの画面へ送る）は200番台でないと数える", () => {
    expect(judgeClosed(off, [302, 302, 302]).closed).toBe(true);
  });

  test("2回だけでは決まらない", () => {
    expect(judgeClosed(off, [404, 404]).done).toBe(false);
  });
});

describe("ログインの画面へ送られた（5章）", () => {
  test("302で、https の .cloudflareaccess.com の /cdn-cgi/access/login", () => {
    expect(isSentToLogin({ status: 302, location: LOGIN })).toBe(true);
  });

  test.each([
    ["301", { status: 301, location: LOGIN }],
    ["送り先がない", { status: 302, location: null }],
    ["http", { status: 302, location: LOGIN.replace("https:", "http:") }],
    ["別の場所", { status: 302, location: "https://example.com/cdn-cgi/access/login/x" }],
    ["似た名前", { status: 302, location: "https://cloudflareaccess.com.example.com/cdn-cgi/access/login" }],
    ["別の道", { status: 302, location: "https://fake-team.cloudflareaccess.com/other" }],
    ["相対", { status: 302, location: "/cdn-cgi/access/login" }],
    ["返事なし", { status: null, location: null }],
  ])("%s は認めない", (_label, response) => {
    expect(isSentToLogin(response)).toBe(false);
  });
});

describe("チーム名の取り出し（伏せ字に使う）", () => {
  test("ログインの画面のアドレスから取り出す", () => {
    expect(teamNameOf(LOGIN)).toBe("fake-team");
  });

  test.each(["https://example.com/", "about:blank", "", "http://127.0.0.1:1/"])("「%s」は null", (address) => {
    expect(teamNameOf(address)).toBeNull();
  });
});

const sent = { status: 302, location: LOGIN };
const notFound = { status: 404, location: null };
const serverError = { status: 500, location: null };
const none = { status: null, location: null };
const all = (response: { status: number | null; location: string | null }) => [response, response, response, response];
const SENT = all(sent);

describe("鍵なしの確認の判定（5章）", () => {
  test.each([
    ["3回目で合格", [SENT, SENT, SENT], "合格"],
    ["4回目で合格", [all(notFound), SENT, SENT, SENT], "合格"],
    ["続かない", [SENT, SENT, all(serverError), SENT, SENT, all(none)], "保護を確かめられない"],
    ["ファイルだけ404", Array(6).fill([sent, sent, notFound, notFound]), "保護を確かめられない"],
    ["1つでも200番台", [SENT, [sent, sent, sent, { status: 204, location: null }]], "見えてしまう"],
    ["返事が1度もない", Array(6).fill(all(none)), "つながらない"],
  ])("%s", (_label, rounds, verdict) => {
    expect(judgeNoKeyRounds(rounds, 6)).toBe(verdict);
    expect(judgeNoKeyRounds(rounds.slice(0, -1), 6)).toBeNull();
  });
});
