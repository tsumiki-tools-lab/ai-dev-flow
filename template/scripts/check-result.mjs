// 確認の結果の記録。手順の途中で止まっても、直前に書いた結果がファイルに残る。
// 閉じるかどうかは、自動実行の設定の中の「閉じるかどうかを判定する」が、このファイルを読んで決める
// （「始める前」「合格」「閉じた」だけが閉じない。ほかは、空や知らない文字も含めて全部閉じる）。
// もとになる設計：docs/features/反映とログイン.md（6章、12章「確認の結果の記録」）
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const RESULT = {
  BEFORE: "始める前",
  CHECKING: "確認中",
  PASSED_BEFORE_SEND: "送る前の合格",
  PASSED: "合格",
  VISIBLE: "見えてしまう",
  UNVERIFIED: "保護を確かめられない",
  UNREACHABLE: "つながらない",
  CLOSED: "閉じた",
  NOT_CLOSED: "閉じたと確かめられない",
};

/** 記録のファイル名。自動実行の設定の中の手順も、同じ名前を使う。 */
export const RESULT_FILE_NAME = "check-result.txt";

function resultPath(env) {
  if (!env.RUNNER_TEMP) throw new Error("結果を書く場所がありません");
  return join(env.RUNNER_TEMP, RESULT_FILE_NAME);
}

/**
 * 結果を書き換える。
 * @param {Record<string, string | undefined>} env RUNNER_TEMP（自動実行の一時フォルダ）を使う
 * @param {string} result RESULT の値
 * 書けなければエラーを投げる。呼ぶ側は、次の操作をせずに失敗にする。
 */
export function writeResult(env, result) {
  writeFileSync(resultPath(env), result, "utf8");
}

/**
 * @param {Record<string, string | undefined>} env
 * @returns {string} 今の結果。まだ書いていなければ空。
 */
export function readResult(env) {
  try {
    return readFileSync(resultPath(env), "utf8");
  } catch {
    return "";
  }
}
