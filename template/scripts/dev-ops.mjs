// 自動実行の手順の入口。使い方：node scripts/dev-ops.mjs <手順の名前> [引数]
// 入力は環境変数（手順ごとの env だけに鍵を渡す）。失敗した時は、終了の番号を1にする。
// もとになる設計：docs/features/反映とログイン.md（12章）
import { runCommand } from "./steps.mjs";

const [name, ...args] = process.argv.slice(2);
process.exitCode = await runCommand(name, args, { env: process.env });
