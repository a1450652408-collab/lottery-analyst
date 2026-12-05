const PW = "C:/Users/14506/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright";
const { chromium } = require(PW);
(async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const errs = [];
  page.on("pageerror", e => errs.push(String(e)));
  await page.goto("http://127.0.0.1:8765/index.html", { waitUntil: "domcontentloaded" });
  await page.click('.tab-btn[data-page="page1"]').catch(e => errs.push("tab page1: " + e.message));
  await page.click('#bar1 .type-btn[data-type="kl8"]').catch(e => errs.push("click kl8: " + e.message));
  await page.waitForTimeout(2000);

  const grab = async () => page.evaluate(() => {
    const box = document.getElementById("x4Body");
    if (!box) return { ok: false };
    const txt = box.textContent.replace(/\s+/g, " ").trim();
    const balls = [...box.querySelectorAll(".ball")].map(b => b.textContent.trim());
    return { ok: true, balls, txt };
  });

  for (const mode of ["trend", "norep", "hot", "warm"]) {
    await page.evaluate(m => window._x4Switch(m), mode);
    await page.waitForTimeout(120);
    const r = await grab();
    console.log("\n===== " + mode + " =====");
    console.log("号码:", r.balls.join(" "));
    console.log(r.txt.slice(0, 700));
  }
  console.log("\nJS 报错:", errs.length ? errs.join(" | ") : "无");
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
