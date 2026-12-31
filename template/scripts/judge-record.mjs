// 合格の記録として認めるかの判定だけを行う（通信しない）。
// もとになる設計：docs/features/自動テストとマージ.md

const CI_WORKFLOW_PATH = ".github/workflows/ci.yml";

export const RECORD_NAME_PREFIX = "verified-tree-";

/**
 * @typedef {object} VerificationRecord
 * @property {{ name: string, expired: boolean }} artifact 合格の記録（成果物）
 * @property {{ event: string, path: string, status: string | null, conclusion: string | null, html_url: string }} run 記録を残した実行
 */

/**
 * @param {VerificationRecord} record
 * @param {string} treeHash 本流のツリー番号
 */
function isAccepted({ artifact, run }, treeHash) {
  return (
    artifact.name === `${RECORD_NAME_PREFIX}${treeHash}` &&
    artifact.expired === false &&
    run.event === "pull_request" &&
    run.path.split("@")[0] === CI_WORKFLOW_PATH &&
    run.status === "completed" &&
    run.conclusion === "success"
  );
}

/**
 * 認められる記録が1つでもあれば verified を true にし、理由と根拠の実行を返す。
 * @param {VerificationRecord[]} records
 * @param {string} treeHash 本流のツリー番号
 * @returns {{ verified: boolean, reason: string, runUrl: string | null }}
 */
export function judgeRecords(records, treeHash) {
  const accepted = records.find((record) => isAccepted(record, treeHash));
  if (accepted) {
    return {
      verified: true,
      reason: "同じ中身で合格した記録があります",
      runUrl: accepted.run.html_url,
    };
  }
  return {
    verified: false,
    reason:
      records.length === 0
        ? "合格の記録がありません"
        : "条件を満たす合格の記録がありません",
    runUrl: null,
  };
}
