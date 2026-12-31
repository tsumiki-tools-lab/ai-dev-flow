import { execFileSync } from "node:child_process";
import type { NextConfig } from "next";

/**
 * 画面に出す版の番号を返す。Gitの版の番号の先頭7桁。取れなければ「不明」。
 * もとになる設計：docs/features/税込計算.md
 */
function resolveAppVersion(): string {
  try {
    return execFileSync("git", ["rev-parse", "--short=7", "HEAD"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "不明";
  }
}

const nextConfig: NextConfig = {
  // ビルドの時に画面へ埋め込む
  env: {
    APP_VERSION: resolveAppVersion(),
  },
};

export default nextConfig;
