// 反映の前に機械で止める間違いの判定と、そのための設定ファイルの読み取り（通信しない）。
// もとになる設計：docs/features/反映とログイン.md（4章）
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { WORKER_NAME } from "./app-config.mjs";

const WORKFLOWS_WITH_KEYS = ["deploy-dev.yml", "operate-dev.yml"];
const FORBIDDEN_KEYS = ["route", "routes", "env", "account_id"];
// secrets.X、secrets['X']、toJSON(secrets)
const SECRET_USE = /\bsecrets\s*[.[)]/i;
const SECRET_INHERIT = /\bsecrets\s*:\s*["']?inherit\b/i;

/**
 * 注と、末尾のカンマが入ったJSON（JSONC）を読む。
 * @param {string} text
 * @returns {Record<string, unknown>} 読めない時は、エラーを投げる。
 */
export function parseJsonc(text) {
  const tokens = /("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g;
  const withoutComments = text.replace(tokens, (_match, string) => string ?? "");
  const trailingCommas = /("(?:\\.|[^"\\])*")|,(?=\s*[}\]])/g;
  return JSON.parse(withoutComments.replace(trailingCommas, (_match, string) => string ?? ""));
}

/**
 * リポジトリから、点検する物を読む。
 * @param {string} rootDir リポジトリの一番上のフォルダ
 * @returns 3つの反映の設定と、自動実行の設定の中身。読めない時は、エラーを投げる。
 */
export function readProjectConfig(rootDir) {
  const readSettings = (name) => parseJsonc(readFileSync(join(rootDir, name), "utf8"));
  const workflowDir = join(rootDir, ".github", "workflows");
  const workflows = Object.fromEntries(
    readdirSync(workflowDir)
      .filter((name) => /\.ya?ml$/.test(name))
      .map((name) => [name, readFileSync(join(workflowDir, name), "utf8")]),
  );
  return {
    app: readSettings("wrangler.jsonc"),
    probe: readSettings("wrangler.probe.jsonc"),
    closed: readSettings("wrangler.closed.jsonc"),
    workflows,
  };
}

/**
 * 4章の6つの条件を調べる。
 * @param {{ app: Record<string, unknown>, probe: Record<string, unknown>, closed: Record<string, unknown>,
 *   workflows: Record<string, string> }} input app はアプリ、probe は見本、closed は閉じる用の設定
 * @returns {{ condition: number, message: string }[]} 合わない条件の番号と文。全部合えば空。
 */
export function judgeConfig({ app, probe, closed, workflows }) {
  const problems = [];
  const add = (condition, message) => problems.push({ condition, message: `条件${condition}：${message}` });
  const settings = [
    ["wrangler.jsonc", app],
    ["wrangler.probe.jsonc", probe],
    ["wrangler.closed.jsonc", closed],
  ];

  for (const [file, values] of settings) {
    if (values.name !== WORKER_NAME) add(1, `${file} の置き場所の名前が ${WORKER_NAME} ではありません`);
    if (values.preview_urls !== false) add(3, `${file} の preview_urls が false ではありません`);
    for (const key of FORBIDDEN_KEYS) {
      if (Object.hasOwn(values, key)) add(4, `${file} に ${key} があります`);
    }
  }
  if (typeof app.workers_dev !== "boolean") {
    add(2, "wrangler.jsonc の workers_dev が、true か false で書いてありません");
  }
  for (const [file, values] of settings.slice(1)) {
    if (values.workers_dev !== false) add(5, `${file} の workers_dev が false ではありません`);
  }
  for (const [file, text] of Object.entries(workflows)) {
    if (SECRET_INHERIT.test(text)) add(6, `${file} に secrets: inherit があります`);
    if (!WORKFLOWS_WITH_KEYS.includes(file) && SECRET_USE.test(text)) {
      add(6, `${file} が鍵（secrets）を使っています`);
    }
  }
  return problems;
}
