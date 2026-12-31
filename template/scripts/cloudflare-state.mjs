// Cloudflareに、置き場所のアドレスの状態を問い合わせる（通信する部品）。
// もとになる設計：docs/features/反映とログイン.md（3章、12章「状態の問い合わせ」）

const REQUEST_TIMEOUT_MS = 30_000;

/**
 * @param {{ accountId: string | undefined, apiToken: string | undefined, workerName: string, fetch?: typeof fetch }} input
 *   apiToken は反映用の鍵
 * @returns {Promise<unknown>} { enabled, previews_enabled }。値の確かめは judge-address.mjs で行う
 * 失敗した時は、番号だけを入れた文のエラーを投げる（返事の中身は出さない）。
 */
export async function fetchSubdomain({ accountId, apiToken, workerName, fetch = globalThis.fetch }) {
  if (!accountId || !apiToken) throw new Error("問い合わせに使う値が登録されていません");
  const url = `https://api.cloudflare.com/client/v4/accounts/${accountId}/workers/workers/${workerName}`;
  let response;
  let body;
  try {
    response = await fetch(url, {
      headers: { authorization: `Bearer ${apiToken}` },
      redirect: "manual",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    body = response.ok ? await response.json() : null;
  } catch {
    throw new Error("Cloudflareへの問い合わせに失敗しました");
  }
  if (!response.ok || body?.success !== true) {
    throw new Error(`Cloudflareへの問い合わせに失敗しました（HTTP ${response.status}）`);
  }
  return body.result?.subdomain;
}
