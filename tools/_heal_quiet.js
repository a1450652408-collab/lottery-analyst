/* 数据「已经是最新」时不该再发请求 —— 否则每个访客都在烧上游的限流额度。
   做法：先让页面补到最新，再刷新一次，数一数还发不发 huiniao 请求。 */
const PW = require("playwright-core");
const { chromium } = PW;
(async () => {
  const b = await chromium.launch({ channel: "chrome", headless: true });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
  const hits = [];
  await ctx.route("**://api.huiniao.top/**", r => { hits.push(r.request().url()); r.continue(); });
  const p = await ctx.newPage();
  await p.goto("http://127.0.0.1:8765/index.html", { waitUntil: "domcontentloaded" });
  await p.waitForTimeout(9000);
  console.log("第一次打开，请求数:", hits.length);
  const before = await p.evaluate(() => window.__LOTTERY_DATA.ssq[0].p + "@" + window.__LOTTERY_DATA.ssq[0].d);
  hits.length = 0;
  await p.reload({ waitUntil: "domcontentloaded" });
  await p.waitForTimeout(9000);
  const after = await p.evaluate(() => window.__LOTTERY_DATA.ssq[0].p + "@" + window.__LOTTERY_DATA.ssq[0].d);
  console.log("数据:", before, "→", after, "（刷新后应从内嵌快照开始，再自愈到同一期）");
  console.log("第二次打开（数据已新），请求数:", hits.length, hits.length === 0 ? "✓ 一次都没发" : "✗ 还在发");
  await b.close();
})();
