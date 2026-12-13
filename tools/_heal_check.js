/* 数据自愈实测：打开的页面里，数据比上游旧一天，看它能不能自己补上。
   跑法：先起静态服务（python -m http.server 8765），再 node tools/_heal_check.js
   注意：huiniao 一分钟只放行三四次，所以这里每一步都隔 7 秒，别连发。 */
const PW = require("playwright-core");
const { chromium } = PW;

(async () => {
  const b = await chromium.launch({ channel: "chrome", headless: true });
  const p = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const errs = [];
  p.on("pageerror", e => errs.push(String(e)));
  /* 掐掉 GitHub 镜像那条线，只验自愈本身（否则会被"别人补的"算成它的功劳） */
  for (const g of ["**://*.github.io/**", "**://ghproxy.net/**", "**://ghfast.top/**",
                   "**://raw.gitmirror.com/**", "**://raw.githubusercontent.com/**"])
    await p.route(g, r => r.abort());

  const snap = () => p.evaluate(() => {
    const D = window.__LOTTERY_DATA || {}, o = {};
    Object.keys(D).forEach(k => { if (D[k] && D[k][0]) o[k] = D[k][0].p + "@" + D[k][0].d + " (" + D[k].length + "期)"; });
    return o;
  });
  const bar = () => p.evaluate(() => {
    const s = document.getElementById("statusBar"), g = document.getElementById("dataBadge");
    return { badge: g ? g.textContent.trim() : "", bar: s ? s.textContent.trim() : "" };
  });

  await p.goto("http://127.0.0.1:8765/index.html", { waitUntil: "domcontentloaded" });
  console.log("打开时 ssq:", JSON.stringify(await snap().then(o => o.ssq)));

  /* 首屏自愈只补当前彩种（ssq），不该顺手把 8 个全问一遍 */
  await p.waitForTimeout(9000);
  let s1 = await snap(), b1 = await bar();
  console.log("9s 后  ssq:", s1.ssq, "| 徽章", b1.badge);
  console.log("        kl8:", s1.kl8, "  ← 应仍是旧期（还没点过去，不该被白白请求）");

  /* 切到快乐8：这一次切换应该触发 kl8 的自愈 */
  await p.locator('.type-btn[data-type="kl8"]').filter({ visible: true }).first().click();
  await p.waitForTimeout(9000);
  let s2 = await snap(), b2 = await bar();
  console.log("\n点快乐8后 kl8:", s2.kl8, "| 徽章", b2.badge);
  console.log("        ", b2.bar.slice(0, 80));
  await p.screenshot({ path: "tools/_heal_check.png" });

  /* 再切一个体彩系（走 huiniao 的 pls） */
  await p.waitForTimeout(4000);
  await p.locator('.type-btn[data-type="pl3"]').filter({ visible: true }).first().click();
  await p.waitForTimeout(9000);
  let s3 = await snap(), b3 = await bar();
  console.log("\n点排列三后 pl3:", s3.pl3, "| 徽章", b3.badge);

  console.log("\nJS 报错:", errs.length ? errs.join(" | ") : "无");
  await b.close();
})();
