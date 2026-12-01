/* 运行时体检：真浏览器打开页面，逐个彩种/页面点一遍，抓 JS 报错。
   主脚本是 IIFE，内部函数不是全局的 —— 所以全程只能用 DOM 点击驱动。
   用法: node _runtime_check.js [url] */
const PW = "C:/Users/14506/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright";
const { chromium } = require(PW);

const URL = process.argv[2] || "http://127.0.0.1:8765/index.html";
const TYPES = ["ssq", "dlt", "kl8", "fc3d", "pl3", "pl5", "qxc", "qlc", "ttcx4", "sh15x5"];

(async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await browser.newPage({ viewport: { width: 420, height: 900 } });

  const errs = [];
  page.on("pageerror", e => errs.push("pageerror: " + e.message));
  page.on("console", m => {
    if (m.type() !== "error") return;
    const t = m.text();
    /* 联网自更新那四个 GitHub 镜像在本机必然连不上，不算代码问题 */
    if (/ERR_CONNECTION_CLOSED|ERR_NAME_NOT_RESOLVED|ERR_TIMED_OUT|Failed to fetch/.test(t)) return;
    errs.push("console: " + t);
  });
  page.on("requestfailed", r => {
    const u = r.url();
    if (!/^https?:/.test(u)) return;
    if (/ghproxy|ghfast|gitmirror|githubio|github\.io/.test(u)) return;  // 镜像失败是环境问题
    errs.push("requestfailed: " + u.replace(/^https?:\/\/[^/]+/, "") + " (" + (r.failure() || {}).errorText + ")");
  });
  page.on("response", r => {
    if (r.status() >= 400 && !/ghproxy|ghfast|gitmirror|github\.io/.test(r.url()))
      errs.push("http " + r.status() + ": " + r.url().replace(/^https?:\/\/[^/]+/, ""));
  });

  await page.goto(URL, { waitUntil: "load" });
  await page.waitForTimeout(2200);

  const snap = async () => page.evaluate(() => ({
    cards: document.querySelectorAll("#enhancedRecs .rec-card").length,
    status: ((document.getElementById("statusBar") || {}).textContent || "").slice(0, 44),
    badge: (document.getElementById("dataBadge") || {}).textContent || "",
    heroBalls: document.querySelectorAll("#basicRecs .rec-balls .ball").length
  }));

  /* 切到推荐页 */
  await page.click('.tab-btn[data-page="page1"]').catch(e => errs.push("tab page1: " + e.message));
  await page.waitForTimeout(500);

  console.log("== 逐个彩种切换 ==");
  for (const t of TYPES) {
    const before = errs.length;
    await page.click(`#bar1 .type-btn[data-type="${t}"]`).catch(e => errs.push("click " + t + ": " + e.message));
    await page.waitForTimeout(t==="kl8"?5000:900);
    const o = await snap();
    console.log("  " + t.padEnd(7) + " 推荐卡 " + String(o.cards).padStart(2) + " · 基本注球 " + String(o.heroBalls).padStart(2) +
      " · 徽章 " + o.badge.padEnd(4) + " · " + o.status + (errs.length > before ? "   ← 有报错" : ""));
  }

  console.log("== 按钮 ==");
  const hasMatrix = await page.evaluate(() => !!document.getElementById("btnMatrix"));
  console.log("  btnMatrix 已删: " + !hasMatrix);
  await page.click("#btnRefreshAll").catch(e => errs.push("refresh: " + e.message));
  await page.waitForTimeout(700);
  await page.click("#btnSaveRec").catch(e => errs.push("save: " + e.message));
  await page.waitForTimeout(500);

  console.log("== 切页 ==");
  for (const p of ["page0", "page1", "page2", "page0", "page1"]) {
    await page.click(`.tab-btn[data-page="${p}"]`).catch(e => errs.push("tab " + p + ": " + e.message));
    await page.waitForTimeout(450);
  }

  console.log("== 缩水工具（fc3d，数字彩）==");
  await page.click('#bar1 .type-btn[data-type="fc3d"]');
  await page.waitForTimeout(900);
  const sv = await page.evaluate(() => {
    const b = document.getElementById("btnShrink");
    return b ? getComputedStyle(b).display : "missing";
  });
  console.log("  btnShrink display = " + sv);
  const shrinkOut = await page.evaluate(() => {
    const b = document.getElementById("btnShrink"); if (b) b.click();
    const i = document.getElementById("shrinkInput"); if (i) i.value = "012345";
    return new Promise(res => setTimeout(() => {
      const g = document.getElementById("btnShrinkGo"); if (g) g.click();
      setTimeout(() => res({
        box: (document.getElementById("shrinkBox") || {}).style.display,
        info: ((document.getElementById("shrinkInfo") || {}).textContent || "").slice(0, 70),
        items: document.querySelectorAll("#shrinkGrid .matrix-item").length
      }), 400);
    }, 200));
  });
  console.log("  shrinkBox=" + shrinkOut.box + " 结果行=" + shrinkOut.items + " · " + shrinkOut.info);

  console.log("== 深度分析卡跨彩种残留（fc3d → ssq）==");
  const daOnFc3d = await page.evaluate(() => {
    const d = document.getElementById("deepAnalysisCard");
    return d ? getComputedStyle(d).display : "missing";
  });
  await page.click('#bar1 .type-btn[data-type="ssq"]');
  await page.waitForTimeout(900);
  const daOnSsq = await page.evaluate(() => {
    const d = document.getElementById("deepAnalysisCard");
    return d ? getComputedStyle(d).display : "missing";
  });
  console.log("  fc3d 时 = " + daOnFc3d + " → ssq 时 = " + daOnSsq + (daOnSsq === "none" ? "  ✓" : "  ✗ 残留"));

  console.log("\n== JS 报错 ==");
  if (!errs.length) console.log("  ✓ 无");
  else {
    const uniq = [...new Set(errs)];
    console.log("  ✗ " + errs.length + " 条 / 去重 " + uniq.length + "：");
    uniq.slice(0, 20).forEach(e => console.log("    " + e.slice(0, 220)));
  }
  await browser.close();
  process.exit(errs.length ? 1 : 0);
})().catch(e => { console.error("harness 崩了: " + e.message); process.exit(2); });
