// テストで使う架空の値と、Cloudflare・GitHub・置き場所の代わりの物。値は全部、架空の物。
// もとになる設計：docs/features/反映とログイン.md（11章）

export const FAKE = {
  token: "fake-api-token-0000",
  accountId: "0123456789abcdef0123456789abcdef",
  appUrl: "https://app-starter-dev.fake-name.workers.dev",
  clientId: "fake-client-id.access",
  clientSecret: "fake-client-secret-9999",
  sha: "abc1234" + "0".repeat(33),
  login: "https://fake-team.cloudflareaccess.com/cdn-cgi/access/login/app-starter-dev?kid=LONGTAIL",
};

export type Content = "前の版" | "見本" | "新しい版" | "戻した版";

/** 置き場所の今の状態。 */
export type World = {
  enabled: boolean;
  previews: boolean;
  content: Content;
  /** ログインの保護が効いているか */
  protectedByAccess: boolean;
  headSha: string | null;
  versions: unknown;
  /** 道具に渡した命令（順番どおり） */
  commands: string[];
  screenChecks: number;
};

export function makeWorld(overrides: Partial<World> = {}): World {
  return {
    enabled: true,
    previews: false,
    content: "前の版",
    protectedByAccess: true,
    headSha: FAKE.sha,
    versions: [
      { id: "id-older", annotations: { "workers/tag": "v-1111111" }, metadata: { created_on: "2026-12-01T00:00:00Z", author_email: "fake.person@example.co.jp" } },
    ],
    commands: [],
    screenChecks: 0,
    ...overrides,
  };
}

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

/** GitHub、CloudflareのAPI、置き場所の画面の代わり。 */
export function fakeFetch(world: World) {
  return async (input: Parameters<typeof fetch>[0]): Promise<Response> => {
    const url = String(input);
    if (url.includes("/git/ref/heads/main")) {
      if (world.headSha === null) return new Response("error", { status: 500 });
      return json({ object: { sha: world.headSha } });
    }
    if (url.startsWith("https://api.cloudflare.com/")) {
      return json({ success: true, result: { subdomain: { enabled: world.enabled, previews_enabled: world.previews } } });
    }
    if (!world.enabled) return new Response("not found", { status: 404 });
    if (world.protectedByAccess) return new Response(null, { status: 302, headers: { location: FAKE.login } });
    return new Response("税込計算", { status: 200 });
  };
}

/** wrangler と opennextjs-cloudflare の代わり。実際の道具は動かさない。 */
export function fakeRun(world: World, appWorkersDev: boolean) {
  return async (tool: string, args: string[]) => {
    const line = [tool, ...args].join(" ");
    world.commands.push(line);
    if (line.startsWith("wrangler deploy --config wrangler.probe.jsonc")) {
      world.content = "見本";
      world.enabled = false;
    } else if (line === "wrangler triggers deploy --config wrangler.closed.jsonc") {
      world.enabled = false;
      world.previews = false;
    } else if (line === "wrangler triggers deploy --config wrangler.jsonc") {
      world.enabled = appWorkersDev;
    } else if (line.startsWith("opennextjs-cloudflare deploy")) {
      world.content = "新しい版";
      world.enabled = appWorkersDev;
    } else if (line.startsWith("wrangler versions list")) {
      const stdout = JSON.stringify(world.versions, null, 2);
      return { ok: true, stdout, output: `${stdout}\n▲ [WARNING] 注意書き [code: 1]` };
    } else if (line.startsWith("wrangler rollback")) {
      world.content = "戻した版";
    }
    return { ok: true, output: `done ${FAKE.appUrl} fake.person@example.co.jp` };
  };
}
