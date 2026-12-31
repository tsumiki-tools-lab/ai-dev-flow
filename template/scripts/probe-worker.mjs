// 見本：中身のない画面。どのアドレスにも、200で「準備中」とだけ返す。
// ログインの保護を、アプリの中身を見せずに確かめるために使う。入力は使わず、エラーは起きない。
// もとになる設計：docs/features/反映とログイン.md（3章、12章「見本」）
const probeWorker = {
  fetch() {
    return new Response("準備中", {
      status: 200,
      headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
    });
  },
};

export default probeWorker;
