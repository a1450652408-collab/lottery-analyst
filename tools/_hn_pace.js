/* 摸清 huiniao 的限流口径：不同间隔连发，看第几个开始 401 */
const PW = require("playwright-core");
const { chromium } = PW;
(async () => {
  const b = await chromium.launch({ channel: "chrome", headless: true });
  const p = await b.newPage();
  await p.goto("http://127.0.0.1:8765/index.html", { waitUntil: "domcontentloaded" });
  const run = async (gapMs, n) => p.evaluate(async ({ gapMs, n }) => {
    const out = [];
    for (let i = 0; i < n; i++) {
      const u = `https://api.huiniao.top/interface/home/lotteryHistory?type=klb&page=1&limit=1&_=${i}`;
      try {
        const r = await fetch(u, { cache: "no-store" });
        const j = await r.json();
        out.push(j.code);
      } catch (e) { out.push("ERR"); }
      if (i < n - 1) await new Promise(x => setTimeout(x, gapMs));
    }
    return out;
  }, { gapMs, n });
  for (const [gap, n] of [[800, 10], [2000, 6]]) {
    console.log(`\n间隔 ${gap}ms × ${n}:`, JSON.stringify(await run(gap, n)));
    await p.waitForTimeout(3000);
  }
  console.log("\n等 60s 再看限额是否恢复...");
  await p.waitForTimeout(60000);
  console.log("60s 后:", JSON.stringify(await run(1000, 6)));
  await b.close();
})();
