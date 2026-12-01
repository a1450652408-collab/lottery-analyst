/* 第三项检验：样本量问题。
   选六 7 码每注中头奖理论概率 = C(20,6)/C(80,6) ≈ 0.00134%，即 1/74,700 注。
   1495 期 × 70~147 注 = 10~22 万注，理论期望只有 1.4~2.9 次。
   这种量级下 6 次 vs 16 次（或 0.02 vs 0.02/期）根本分不出高下 —— 这里把「随机波动」量化出来。
   用法: node _pool_check3.js */
const fs = require("fs");
const vt = fs.readFileSync(__dirname + "/_tw_verify.js", "utf8");
eval(vt.slice(vt.indexOf("function getNums(item) {"), vt.indexOf("/* ==== 以上为原样拷贝 ==== */")));
const data = JSON.parse(fs.readFileSync(__dirname + "/../data/kl8_500.json", "utf8"));
const dn = data.map(d => getNums(d));
function comb(n, r) { if (r < 0 || r > n || n < 0) return 0; let v = 1; for (let i = 0; i < r; i++) v = v * (n - i) / (i + 1); return Math.round(v); }

const R = 1495;
const PL = [
  { k: 2, m: 3, nm: "选二3码" }, { k: 3, m: 4, nm: "选三4码" },
  { k: 4, m: 5, nm: "选四5码" }, { k: 6, m: 7, nm: "选六7码" }
];
const U = { 10: 10, 20: 21 };   /* 去重后的组数 */

console.log("== 一等奖的样本量：1495 期实际能产生几次「全中」？==");
console.log("  玩法      池  注/期   总注数   单注头奖概率      理论期望次数   实测次数   泊松 95% 区间");
for (const pl of PL) {
  const p = comb(20, pl.k) / comb(80, pl.k);
  for (const pool of [10, 20]) {
    const bets = U[pool] * comb(pl.m, pl.k);
    const total = bets * R;
    const lam = total * p;
    const sd = Math.sqrt(lam);
    const lo = Math.max(0, Math.round(lam - 1.96 * sd)), hi = Math.round(lam + 1.96 * sd);
    console.log("  " + pl.nm.padEnd(9) + String(pool).padStart(3) + String(bets).padStart(6) +
      String(total).padStart(10) + (p * 100).toFixed(5).padStart(12) + "%" +
      lam.toFixed(2).padStart(14) + String(hi).padStart(12).replace(/^\s+/, "  (") + " ~ " + hi);
  }
}

console.log("\n== 换个说法：要达到「前20 比 前10 多一倍头奖」在统计上可信，需要多少期 ==");
console.log("  直观算：如果真实比率就是 1:1，靠运气出现 2:1 的偏差需要多长的窗口？");
for (const pl of PL) {
  const p = comb(20, pl.k) / comb(80, pl.k);
  const b10 = U[10] * comb(pl.m, pl.k);
  const lamPerPeriod = b10 * p;
  /* 两次独立泊松 λ 之比，要能分辨 2 倍差异，需要各自 λ ≈ (1.96+1.96)^2/(1/2)² 量级
     用简化判据：λ >= 8 时 2 倍差异才有 80% 把握 */
  const need = Math.ceil(8 / lamPerPeriod);
  console.log("  " + pl.nm.padEnd(9) + " 每期期望头奖 " + lamPerPeriod.toFixed(3) + " 注" +
    " → 要看到稳定差异约需 " + need.toLocaleString() + " 期（≈" + (need / 365).toFixed(1) + " 年）");
}

console.log("\n== 回归到本质：单注一等奖概率只由「马」决定，跟池大小无关 ==");
for (const pl of PL) {
  console.log("  " + pl.nm.padEnd(9) + " 单注 P(全中" + pl.k + ") = C(20," + pl.k + ")/C(80," + pl.k + ") = " +
    (comb(20, pl.k) / comb(80, pl.k) * 100).toFixed(5) + "%" +
    "   池从 10 加到 20 只改「买几注」，不改这个概率");
}
