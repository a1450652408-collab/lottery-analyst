#!/usr/bin/env node
/* 快乐8「走势榜前 10 个号」历史命中回测
   同一张榜（形状数 → 连出 → 小号），取前 10 个号，回放全部历史，看每期中了几个。
   两种玩法口径都算：
     ① 选五 10 码复式 —— C(10,5)=252 注 × 2 = 504 元/期；中5=1000 / 中4=20 / 中3=3
     ② 选十 单式      —— 1 注 × 2 元/期；中10=500万 / 中9=8000 / 中8=800 / 中7=80 / 中6=5 / 中5=3 / 全不中=2
   用法：node tools/_x10_max.js [data/kl8_500.json] */
"use strict";
const fs = require("fs");
const path = require("path");

const FILE = process.argv[2] || path.join(__dirname, "..", "data", "kl8_500.json");
const data = JSON.parse(fs.readFileSync(FILE, "utf8"));
const getNums = it => (it && (it.n || it.nums || it.red)) || [];

function trendCalc(src, off) {
  off = off || 0;
  const W = Math.min(30, Math.max(0, src.length - off));
  if (!W) return { s: {}, det: {}, W: 0 };
  const win = [];
  for (let i = 0; i < W; i++) {
    const st = {};
    for (const n of getNums(src[off + i])) st[n] = 1;
    win.push(st);
  }
  const cur = win[0], prev = win[1] || {};
  const s = {}, det = {};
  for (let n = 1; n <= 80; n++) {
    let gap = 0, started = false, streak = 0;
    for (let i = 0; i < W; i++) { if (win[i][n]) { started = true; } else if (!started) gap++; }
    for (let i = 0; i < W; i++) { if (win[i][n]) streak++; else break; }
    const rp = cur[n] ? 1 : 0;
    const lh = (cur[n - 1] || cur[n + 1]) ? 1 : 0;
    const xl = ((cur[n - 1] && prev[n - 2]) || (cur[n + 1] && prev[n + 2])) ? 1 : 0;
    const ex = ((cur[n + 1] && cur[n + 2]) || (cur[n - 2] && cur[n - 1])) ? 1 : 0;
    s[n] = rp + lh + ex + xl + (streak >= 2 ? 1 : 0);
    det[n] = { gap, streak };
  }
  return { s, det, W };
}
function trendCmp(a, b, A) {
  let d = (A.s[b] || 0) - (A.s[a] || 0);
  if (d) return d;
  d = ((A.det[b] || {}).streak || 0) - ((A.det[a] || {}).streak || 0);
  return d || (a - b);
}

const M = 10;
const comb = (n, r) => {
  if (r < 0 || r > n || n < 0) return 0;
  let v = 1;
  for (let i = 0; i < r; i++) v = (v * (n - i)) / (i + 1);
  return Math.round(v);
};

/* ① 选五 10 码复式 */
const PAY5 = { 5: 1000, 4: 20, 3: 3 };
const pz5 = m => [5, 4, 3].reduce((a, j) => a + comb(m, j) * comb(M - m, 5 - j) * PAY5[j], 0);
/* ② 选十 单式（官方：中10=500万 / 中9=8000 / 中8=800 / 中7=80 / 中6=5 / 中5=3 / 全不中=2） */
const PAY10 = { 10: 5000000, 9: 8000, 8: 800, 7: 80, 6: 5, 5: 3, 0: 2 };
const pz10 = m => PAY10[m] || 0;

const dist = new Array(M + 1).fill(0);
let n = 0, sum5 = 0, sum10 = 0, best = { m: -1 }, rows7 = [];
for (let li = 0; li + 5 < data.length; li++) {
  const T = trendCalc(data, li + 1);
  const ord = [];
  for (let q = 1; q <= 80; q++) ord.push(q);
  ord.sort((a, b) => trendCmp(a, b, T));
  const picks = ord.slice(0, M);
  const dset = new Set(getNums(data[li]));
  const m = picks.filter(x => dset.has(x)).length;
  dist[m]++; n++;
  sum5 += pz5(m); sum10 += pz10(m);
  if (m > best.m) best = { m, p: data[li].p, d: data[li].d, picks: picks.slice(), prize5: pz5(m), prize10: pz10(m), draw: [...dset].sort((a, b) => a - b) };
  if (m >= 7) rows7.push({ p: data[li].p, d: data[li].d, m, p5: pz5(m), p10: pz10(m) });
}

const N9 = comb(80, 10);
const hyp = m => (comb(20, m) * comb(60, 10 - m)) / N9;

console.log("牌池 = 走势榜前 10 个号 · 回放", n, "期（无前视）\n");
console.log("中了几个 | 实际期数 |  占比   | 理论期望期数");
for (let m = M; m >= 0; m--) {
  const bar = "█".repeat(Math.max(0, Math.round((dist[m] / n) * 120)));
  console.log(
    `  ${String(m).padStart(2)} 个  | ${String(dist[m]).padStart(6)} | ${(dist[m] / n * 100).toFixed(3).padStart(6)}% | ${(hyp(m) * n).toFixed(3).padStart(6)}  ${bar}`
  );
}
console.log("\n最常出现的命中数:", dist.indexOf(Math.max(...dist)), "个（", dist[dist.indexOf(Math.max(...dist))], "期 ）");
console.log("历史最高:", best.m, "个  ·", best.p, best.d);
console.log("  选的 10 码:", best.picks.slice().sort((a, b) => a - b).join(","));
console.log("  当期开奖  :", best.draw.join(","));
console.log("  若打选五10码复式:", best.prize5.toLocaleString(), "元 /", "若打选十单式:", best.prize10.toLocaleString(), "元");

const c5 = 504, c10 = 2;
console.log("\n【口径① 选五 10 码复式】252 注 × 2 = 504 元/期");
console.log("  累计回款", sum5.toLocaleString(), "/ 成本", (n * c5).toLocaleString(), "→ 净", (sum5 - n * c5).toLocaleString(), "，回本率", (sum5 / (n * c5) * 100).toFixed(2) + "%");
let e5 = 0;
for (let m = 0; m <= M; m++) e5 += hyp(m) * pz5(m);
console.log("  理论期望回款", e5.toFixed(2), "元/期 → 返奖率", (e5 / c5 * 100).toFixed(2) + "%");

console.log("\n【口径② 选十 单式】1 注 2 元/期");
console.log("  累计回款", sum10.toLocaleString(), "/ 成本", (n * c10).toLocaleString(), "→ 净", (sum10 - n * c10).toLocaleString(), "，回本率", (sum10 / (n * c10) * 100).toFixed(2) + "%");
let e10 = 0;
for (let m = 0; m <= M; m++) e10 += hyp(m) * pz10(m);
console.log("  理论期望回款", e10.toFixed(4), "元/期 → 返奖率", (e10 / c10 * 100).toFixed(2) + "%");

console.log("\n中 7 个以上的期次:");
if (!rows7.length) console.log("  一次都没有");
else rows7.forEach(r => console.log(`  ${r.p} ${r.d}  中${r.m}  选五复式 ${r.p5.toLocaleString()} 元 / 选十单式 ${r.p10.toLocaleString()} 元`));

console.log("\n理论：10 个全中概率 =", (hyp(10) * 100).toExponential(3) + "%  ≈", (1 / hyp(10) / 10000).toFixed(0), "万期一次");
console.log("理论：中 9 个概率 =", (hyp(9) * 100).toFixed(5) + "%  →", n, "期里期望", (hyp(9) * n).toFixed(3), "次");
console.log("理论：中 8 个概率 =", (hyp(8) * 100).toFixed(4) + "%  →", n, "期里期望", (hyp(8) * n).toFixed(2), "次");
