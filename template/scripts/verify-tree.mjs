// マージ後の照合: 本流の中身が、申請で合格した物と同じかを調べる。
// 迷ったらテストする側に倒す。問い合わせに失敗しても、このプログラムは正常に終わる。
// 出力：verified（true か false）と、画面のまとめ。
// もとになる設計：docs/features/自動テストとマージ.md
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { judgeRecords, RECORD_NAME_PREFIX } from "./judge-record.mjs";

const REQUEST_TIMEOUT_MS = 30_000;

async function getJson(path) {
  const { GITHUB_API_URL = "https://api.github.com", GITHUB_REPOSITORY, GITHUB_TOKEN } = process.env;
  const response = await fetch(`${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}${path}`, {
    headers: {
      accept: "application/vnd.github+json",
      authorization: `Bearer ${GITHUB_TOKEN}`,
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`GitHubへの問い合わせに失敗しました（HTTP ${response.status}）`);
  }
  return response.json();
}

async function findRecords(treeHash) {
  const { artifacts } = await getJson(
    `/actions/artifacts?name=${RECORD_NAME_PREFIX}${treeHash}&per_page=100`,
  );
  return Promise.all(
    artifacts.map(async (artifact) => ({
      artifact,
      run: await getJson(`/actions/runs/${artifact.workflow_run.id}`),
    })),
  );
}

async function verify() {
  try {
    const treeHash = execFileSync("git", ["rev-parse", "HEAD^{tree}"], { encoding: "utf8" }).trim();
    return judgeRecords(await findRecords(treeHash), treeHash);
  } catch (error) {
    return { verified: false, reason: `確かめられませんでした: ${error.message}`, runUrl: null };
  }
}

const { verified, reason, runUrl } = await verify();

const summary = [
  "## 照合",
  `- 結果: ${verified ? "一致（テストは繰り返さない）" : "確認できず（テストを行う）"}`,
  `- 理由: ${reason}`,
  ...(runUrl ? [`- 根拠の実行: ${runUrl}`] : []),
].join("\n");

console.log(summary);
if (process.env.GITHUB_STEP_SUMMARY) {
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`);
}
if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, `verified=${verified}\n`);
}
