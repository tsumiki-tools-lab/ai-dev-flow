// 組み立てた後の形の設定。組み立てる時に作った画面をそのまま返し、開くたびには作らない
// （無料プランの処理時間、1回10ミリ秒に収めるため）。
// もとになる設計：docs/features/反映とログイン.md（12章「open-next.config.ts」）
import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import staticAssetsIncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/static-assets-incremental-cache";

export default defineCloudflareConfig({
  incrementalCache: staticAssetsIncrementalCache,
  enableCacheInterception: true,
});
