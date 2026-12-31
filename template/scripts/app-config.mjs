// アプリごとに変える値をまとめる（置き場所の名前の比べ先、画面の印、鍵のファイルのフォルダ）。
// 入力と出力：値だけを公開する。通信も読み書きもしないので、失敗しない。
// wrangler の3つの設定の名前は、別に変える（4章の条件1が、ここの名前と比べる）。
// もとになる設計：docs/features/反映とログイン.md（4章、13章）

/** 置き場所（Worker）の名前。 */
export const WORKER_NAME = "app-starter-dev";

/** 画面が開いた印：見出し。 */
export const SCREEN_HEADING = "税込計算";

/** 画面が開いた印：ボタンの名前。 */
export const SCREEN_START_BUTTON = "計算する";

/** このPCで担当用の鍵のファイル（access.env）を置く、利用者のフォルダの下のフォルダ名。 */
export const ACCESS_ENV_DIR_NAME = ".app-starter-dev";
