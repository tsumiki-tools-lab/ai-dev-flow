// 版の番号と印、戻す版の選び方の判定だけを行う（通信しない）。
// もとになる設計：docs/features/反映とログイン.md（7章、12章）

const SHORT_VERSION = /^[0-9a-f]{7}$/;
const LIST_ERROR = "版の一覧を読めませんでした";

/**
 * @param {unknown} value
 * @returns {boolean} 版の7桁（0〜9、a〜f）なら true。
 */
export function isShortVersion(value) {
  return typeof value === "string" && SHORT_VERSION.test(value);
}

/**
 * 反映する版に付ける印を作る。数字に見える版が別の数字に変わらないように、v- を付ける。
 * @param {string} version 版の7桁
 * @returns {string} 例：v-abc1234。7桁でない時は、エラーを投げる。
 */
export function versionTag(version) {
  if (!isShortVersion(version)) throw new Error("版の番号が7桁ではありません");
  return `v-${version}`;
}

/**
 * 版の一覧（wrangler versions list --json）から、戻す版を選ぶ。同じ印が複数あれば、作られた日時が新しい物。
 * @param {unknown} list 一覧。作った人のメールが入っているので、中身はどこにも出さない
 * @param {string} version 版の7桁
 * @returns {string | null} 版の番号。見つからなければ null。形が壊れていれば、中身を含まない文のエラーを投げる。
 */
export function findVersionByTag(list, version) {
  if (!Array.isArray(list)) throw new Error(LIST_ERROR);
  const tag = versionTag(version);
  const matches = list
    .filter((item) => item?.annotations?.["workers/tag"] === tag)
    .map((item) => ({ id: item.id, createdMs: Date.parse(item.metadata?.created_on) }));
  if (matches.some(({ id, createdMs }) => typeof id !== "string" || Number.isNaN(createdMs))) {
    throw new Error(LIST_ERROR);
  }
  matches.sort((a, b) => b.createdMs - a.createdMs);
  return matches[0]?.id ?? null;
}
