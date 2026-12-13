/* 断档演练：把快乐8本地数据砍掉最新 10 期（模拟 CI 死了 10 天），
   看自愈能不能一次把洞补齐，而不是只补 6 期留个缺口。
   注意：这会真打一次 limit=300 的大请求，跑完请等一分钟再跑别的测试。 */
const PW = require("playwright-core");
const { chromium } = PW;
(async () => {
  const b = await chromium.launch({ channel: "chrome", headless: true });
  const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  const errs = [];
  p.on("pageerror", e => errs.push(String(e)));
  for (const g of ["**://*.github.io/**", "**://ghproxy.net/**", "**://ghfast.top/**",
                   "**://raw.gitmirror.com/**", "**://raw.githubusercontent.com/**"])
    await p.route(g, r => r.abort());

  await p.goto("http://127.0.0.1:8765/index.html", { waitUntil: "domcontentloaded" });
  await p.waitForTimeout(9000);   /* 让首屏自愈(ssq)跑完，别和本测抢限流额度 */

  const cut = await p.evaluate(() => {
    const D = window.__LOTTERY_DATA;
    D.kl8 = D.kl8.slice(10);
    delete window._cache["kl8"];
    return D.kl8[0].p + "@" + D.kl8[0].d + " (" + D.kl8.length + "期)";
  });
  console.log("砍完后:", cut);

  const t0 = Date.now();
  const hit = await p.evaluate(() => { window.__kbTrace = []; return window.__kbHeal("kl8"); });
  console.log("自愈:", hit, "耗时", (Date.now() - t0) + "ms");
  console.log("trace:", JSON.stringify(await p.evaluate(() => window.__kbTrace)));

  const after = await p.evaluate(() => {
    const D = window.__LOTTERY_DATA.kl8, holes = [];
    for (let i = 1; i < 40 && i < D.length; i++) {
      const a = Date.parse(D[i - 1].d), c = Date.parse(D[i].d);
      const g = Math.round((a - c) / 86400000);
      if (g > 1) holes.push(D[i].p + "→" + D[i - 1].p + " 空" + (g - 1) + "天");
    }
    return { head: D[0].p + "@" + D[0].d, count: D.length, holes };
  });
  console.log("自愈后:", JSON.stringify(after));
  console.log("JS 报错:", errs.length ? errs.join(" | ") : "无");
  await b.close();
})();
