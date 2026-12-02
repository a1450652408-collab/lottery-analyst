const PW = "C:/Users/14506/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright";
const { chromium } = require(PW);
(async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await browser.newPage();
  const errs = [];
  page.on("pageerror", e => errs.push(String(e)));
  await page.goto("http://127.0.0.1:8765/index.html", { waitUntil: "domcontentloaded" });
  await page.click('.tab-btn[data-page="page1"]').catch(e => errs.push("tab page1: " + e.message));
  await page.click('#bar1 .type-btn[data-type="kl8"]').catch(e => errs.push("click kl8: " + e.message));
  await page.waitForTimeout(2000);
  const r = await page.evaluate(() => {
    const all = document.querySelectorAll(".rec-card");
    let card = null;
    for (const c of all) {
      if ((c.textContent || "").includes("选八·50注")) { card = c; break; }
    }
    if (!card) return { found: false, n: all.length, cards: [...all].map(c => (c.querySelector(".rec-header")||{}).textContent).filter(Boolean).slice(0, 25) };
    const txt = card.textContent.replace(/\s+/g, " ").trim();
    const m = txt.match(/上期\s*(\d+-\d+)\s*最佳命中\s*(\d+)\s*个\s*｜\s*50注回款\s*([\d,]+)\s*\/\s*成本\s*100\s*元（([+−-])(\d+)）/);
    return {
      found: true,
      hitLine: m ? m[0] : "NOT MATCHED",
      date: m ? m[1] : "-", best: m ? m[2] : "-", pay: m ? m[3] : "-", delta: m ? m[4] + m[5] : "-",
      betCount: (txt.match(/\d{2} \d{2} \d{2} \d{2} \d{2} \d{2} \d{2} \d{2}/g) || []).length,
      snippet: txt.slice(0, 460)
    };
  });
  console.log(JSON.stringify(r, null, 2));
  console.log("JS 报错:", errs.length ? errs.join(" | ") : "无");
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
