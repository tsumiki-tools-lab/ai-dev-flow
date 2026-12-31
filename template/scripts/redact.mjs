// 出力する文の中の、鍵の値、アドレス、メールアドレス、チーム名を伏せ字にする（通信しない）。
// 2つの自動実行と、担当用の入口の、全部の出力に使う。
// もとになる設計：docs/features/反映とログイン.md（11章の5、12章「wranglerの出力」「ログインの画面のアドレス」）

// 前に付くチーム名と、後ろに続く文字（空白か引用符の手前まで）ごと伏せる。https:// がなくても同じ
const LOGIN_ADDRESS = /(?:https?:\/\/)?[a-z0-9._-]*\.cloudflareaccess\.com[^\s"']*/gi;
const WORKERS_ADDRESS = /(?:https?:\/\/)?[a-z0-9._-]*\.workers\.dev[^\s"']*/gi;
const EMAIL = /[a-z0-9._%+-]+(?:@|%40)[a-z0-9.-]+\.[a-z]{2,}/gi;
const ACCESS_CLIENT_ID = /[a-z0-9-]+\.access\b/gi;
// 鍵の始まりの文字と、後に続く英数字の全部。登録していない鍵が出た時の備え
const PREFIXED_KEY = /(?:cfast|cfat|cfut)_[a-z0-9]+/gi;
// アカウントの番号（32桁）や鍵の中身（64桁）の形。版の番号（40桁）は残す
const HEX_KEY = /(?<![0-9a-f])(?:[0-9a-f]{64}|[0-9a-f]{32})(?![0-9a-f])/gi;

/** 短すぎる値を伏せると、ふつうの文まで壊れるので、この文字数より短い値は対象にしない。 */
const MIN_SECRET_LENGTH = 4;

/**
 * @param {string} text 出力する文
 * @param {(string | undefined)[]} [secretValues] 登録した鍵の値やアドレス。ない物は飛ばす
 * @returns {string} 伏せ字にした文。エラーは投げない。
 *   登録していなくても、アドレス、メールアドレス、鍵の形（cfast_、cfat_、cfut_ で始まる物を含む）は伏せる。
 */
export function redact(text, secretValues = []) {
  const values = secretValues
    .flatMap((value) => (value ? [value, value.replace(/^[a-z]+:\/\//i, ""), ...value.split(/\r?\n/)] : []))
    .map((value) => value.trim())
    .filter((value) => value.length >= MIN_SECRET_LENGTH)
    .sort((a, b) => b.length - a.length);
  const masked = String(text)
    .replace(LOGIN_ADDRESS, "[ログインの画面のアドレス]")
    .replace(WORKERS_ADDRESS, "[アドレス]");
  return values
    .reduce((result, value) => result.replaceAll(value, "[伏せ字]"), masked)
    // ほかの形より先に当てる。後にすると、鍵の途中だけが伏せられて、残りが出ることがある
    .replace(PREFIXED_KEY, "[伏せ字]")
    .replace(EMAIL, "[メールアドレス]")
    .replace(ACCESS_CLIENT_ID, "[伏せ字]")
    .replace(HEX_KEY, "[伏せ字]");
}
