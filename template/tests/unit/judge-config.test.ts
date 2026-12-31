// 自動テスト1：反映の前に機械で止める間違い。もとになる設計：docs/features/反映とログイン.md（4章、11章）
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { judgeConfig, parseJsonc, readProjectConfig } from "../../scripts/judge-config.mjs";

type Settings = Parameters<typeof judgeConfig>[0];

function goodSettings(): Settings {
  return {
    app: { name: "app-starter-dev", workers_dev: false, preview_urls: false },
    probe: { name: "app-starter-dev", workers_dev: false, preview_urls: false },
    closed: { name: "app-starter-dev", workers_dev: false, preview_urls: false },
    workflows: {
      "deploy-dev.yml": "env:\n  TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}\n",
      "operate-dev.yml": "env:\n  TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}\n",
      "ci.yml": "jobs:\n  checks:\n    uses: ./.github/workflows/checks.yml\n",
    },
  };
}

type Break = [string, number, (settings: Settings) => void];

const breaks: Break[] = [
  ["アプリの名前が違う", 1, (s) => void (s.app.name = "other")],
  ["見本の名前が違う", 1, (s) => void (s.probe.name = "other")],
  ["閉じる用の名前が違う", 1, (s) => void (s.closed.name = "other")],
  ["workers_dev がない", 2, (s) => void delete s.app.workers_dev],
  ["workers_dev が文字", 2, (s) => void (s.app.workers_dev = "false")],
  ["アプリの preview_urls がない", 3, (s) => void delete s.app.preview_urls],
  ["見本の preview_urls が true", 3, (s) => void (s.probe.preview_urls = true)],
  ["閉じる用の preview_urls が true", 3, (s) => void (s.closed.preview_urls = true)],
  ["route がある", 4, (s) => void (s.app.route = "example.com/*")],
  ["routes がある", 4, (s) => void (s.probe.routes = [])],
  ["env がある", 4, (s) => void (s.closed.env = {})],
  ["account_id がある", 4, (s) => void (s.app.account_id = "x")],
  ["閉じる用が開く", 5, (s) => void (s.closed.workers_dev = true)],
  ["見本が開く", 5, (s) => void (s.probe.workers_dev = true)],
  ["見本の workers_dev がない", 5, (s) => void delete s.probe.workers_dev],
  ["ほかの自動実行が鍵を使う", 6, (s) => void (s.workflows["ci.yml"] += "x: ${{ secrets.CF_ACCESS_CLIENT_ID }}\n")],
  ["角かっこで鍵を使う", 6, (s) => void (s.workflows["ci.yml"] += "x: ${{ secrets['A'] }}\n")],
  ["鍵を丸ごと渡す", 6, (s) => void (s.workflows["ci.yml"] += "x: ${{ toJSON(secrets) }}\n")],
  ["secrets: inherit", 6, (s) => void (s.workflows["deploy-dev.yml"] += "    secrets: inherit\n")],
  ["引用符つきの inherit", 6, (s) => void (s.workflows["ci.yml"] += "    secrets: 'inherit'\n")],
];

describe("設定の点検", () => {
  test("正しい設定は通る", () => {
    expect(judgeConfig(goodSettings())).toEqual([]);
  });

  test("アプリの workers_dev は true でもよい", () => {
    const settings = goodSettings();
    settings.app.workers_dev = true;
    expect(judgeConfig(settings)).toEqual([]);
  });

  test.each(breaks)("%s は条件%iで止まる", (_label, condition, breakIt) => {
    const settings = goodSettings();
    breakIt(settings);
    const problems = judgeConfig(settings);
    expect(problems.map((problem) => problem.condition)).toContain(condition);
    expect(new Set(problems.map((problem) => problem.condition))).toEqual(new Set([condition]));
  });

  test("今のリポジトリの設定は通る", () => {
    expect(judgeConfig(readProjectConfig(process.cwd()))).toEqual([]);
  });

  // workers_dev の値は固定しない。「開ける」に変えるだけの申請が通る必要がある（3章）
  test("閉じる用は、名前と2つの false だけ。見本用は見本のプログラムを指す", () => {
    const rest = { ...readProjectConfig(process.cwd()).closed };
    delete rest.$schema;
    expect(rest).toEqual({ name: "app-starter-dev", workers_dev: false, preview_urls: false });
    expect(readFileSync("wrangler.probe.jsonc", "utf8")).toContain("probe-worker.mjs");
  });

  test("ほかの形の反映の設定（wrangler.json、wrangler.toml）はない", () => {
    expect(readdirSync(process.cwd()).filter((name) => /^wrangler\.(json|toml)$/.test(name))).toEqual([]);
  });
});

describe("parseJsonc", () => {
  test("注と末尾のカンマを読み飛ばし、文字の中の // は残す", () => {
    const text = '{\n // 注\n "a": "https://x", /* b */ "c": [1, 2,],\n}';
    expect(parseJsonc(text)).toEqual({ a: "https://x", c: [1, 2] });
  });
});
