// 反映してよいかの判定だけを行う（通信しない）。
// もとになる設計：docs/features/反映とログイン.md（3章の1と2、12章）

/**
 * 照合の結果が文字の "true" で、この実行のコミット番号と本流の先頭の番号が同じ時だけ、反映してよい。
 * @param {{ verified: string | undefined, runSha: string | undefined, headSha: string | null }} input
 *   headSha は、問い合わせに失敗した時は null。
 * @returns {{ allowed: boolean, reason: string }} エラーは投げない。迷う時は allowed が false。
 */
export function judgeDeployAllowed({ verified, runSha, headSha }) {
  if (verified !== "true") {
    return { allowed: false, reason: "照合の結果が「一致」ではないため、反映しません" };
  }
  if (!headSha || !runSha) {
    return { allowed: false, reason: "本流の先頭を確かめられないため、反映しません" };
  }
  if (runSha !== headSha) {
    return { allowed: false, reason: "この実行の版が、今の本流の先頭と違うため、反映しません" };
  }
  return { allowed: true, reason: "照合は一致で、今の本流の先頭です" };
}
