#!/usr/bin/env node
/* 快乐8「榜单前9·选五 1 组 9 码复式」历史最高命中回测
   完全复刻 index.html 的算法：
     榜单 = _trendCalc(data, li+1) + _trendCmp（形状数 → 连出 → 小号），取前 9；
     build() 在 POOL=9、st=17 时把 9 个下标全走一遍 → 这一组就是榜前 9 名本身；
     结算：一组里 m 个命中 → 中 j 个的注数 = C(m,j)·C(9-m,5-j)，
     奖金 中5=1000 / 中4=20 / 中3=3（每注 2 元）。
   用法：node tools/_x5_9max.js [data/kl8_500.json] */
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
  const zone = new Array(8).fill(0);
  for (let i = 0; i < Math.min(10, W); i++) for (const kk in win[i]) zone[Math.floor((+kk - 1) / 10)]++;
  const s = {}, det = {};
  for (let n = 1; n <= 80; n++) {
    let c = 0, gap = 0, started = false, streak = 0;
    for (let i = 0; i < W; i++) { if (win[i][n]) { c++; started = true; } else if (!started) gap++; }
    for (let i = 0; i < W; i++) { if (win[i][n]) streak++; else break; }
    const rp = cur[n] ? 1 : 0;
    const lh = (cur[n - 1] || cur[n + 1]) ? 1 : 0;
    const xl = ((cur[n - 1] && prev[n - 2]) || (cur[n + 1] && prev[n + 2])) ? 1 : 0;
    const ex = ((cur[n + 1] && cur[n + 2]) || (cur[n - 2] && cur[n - 1])) ? 1 : 0;
    const stn = streak >= 2 ? 1 : 0;
    s[n] = rp + lh + ex + xl + stn;
    det[n] = { c, gap, streak, zone: zone[Math.floor((n - 1) / 10)] || 0 };
  }
  return { s, det, zone, W };
}
function trendCmp(a, b, A) {
  let d = (A.s[b] || 0) - (A.s[a] || 0);
  if (d) return d;
  d = ((A.det[b] || {}).streak || 0) - ((A.det[a] || {}).streak || 0);
  return d || (a - b);
}

const POOL = 9, K = 5, M = 9, PAY = { 5: 1000, 4: 20, 3: 3 };
const comb = (n, r) => {
  if (r < 0 || r > n || n < 0) return 0;
  let v = 1;
  for (let i = 0; i < r; i++) v = (v * (n - i)) / (i + 1);
  return Math.round(v);
};
const prizeOf = m => {
  let pz = 0;
  for (const j of [5, 4, 3]) pz += comb(m, j) * comb(M - m, K - j) * PAY[j];
  return pz;
};

const dist = new Array(10).fill(0);
let bingo = 0, sumPrize = 0, best = { m: -1, pz: 0 }, rows = [];

for (let li = 0; li + 5 < data.length; li++) {
  const T = trendCalc(data, li + 1);
  const ord = [];
  for (let q = 1; q <= 80; q++) ord.push(q);
  ord.sort((a, b) => trendCmp(a, b, T));
  const picks = ord.slice(0, POOL);
  const dset = new Set(getNums(data[li]));
  const m = picks.filter(n => dset.has(n)).length;
  const pz = prizeOf(m);
  dist[m]++;
  sumPrize += pz;
  if (pz > best.pz) best = { m, pz, p: data[li].p, d: data[li].d, picks: picks.slice(), draw: [...dset] };
  if (m >= 7) rows.push({ p: data[li].p, d: data[li].d, m, pz, picks: picks.slice() });
  bingo++;
}

const n = bingo, cost = 252;
console.log("数据:", path.basename(FILE), data.length, "期 ·", "回放", n, "期（每期只用当期之前的走势选号）\n");
console.log("命中个数分布（9 码里中了几个）:");
for (let m = 9; m >= 0; m--) {
  if (!dist[m]) continue;
  const bar = "█".repeat(Math.max(1, Math.round((dist[m] / n) * 200)));
  console.log(`  ${m} 中: ${String(dist[m]).padStart(4)} 期  ${(dist[m] / n * 100).toFixed(3).padStart(7)}%  ${bar}`);
}
console.log("\n最高命中:", best.m, "个  →  奖金", best.pz.toLocaleString(), "元（成本 252 元，净 +" + (best.pz - 252).toLocaleString() + "）");
console.log("  期号", best.p, best.d);
console.log("  选的 9 码:", best.picks.join(","));
console.log("  当期开奖 :", best.draw.sort((a, b) => a - b).join(","));
console.log("\n累计回款", sumPrize.toLocaleString(), "元 / 成本", (n * cost).toLocaleString(), "元 → 净", (sumPrize - n * cost).toLocaleString(), "元，回本率", (sumPrize / (n * cost) * 100).toFixed(2) + "%");
console.log("\n中 7 个以上的期次:");
if (!rows.length) console.log("  一次都没有");
else rows.forEach(r => console.log(`  ${r.p} ${r.d}  中${r.m}  奖金 ${r.pz.toLocaleString()}  号码 ${r.picks.join(",")}`));

/* 期望校验：m 的理论分布是超几何(80,20,9)，理论上限就是 9 */
let expP = 0;
for (let m = 0; m <= 9; m++) expP += (comb(20, m) * comb(60, 9 - m)) / comb(80, 9) * prizeOf(m);
console.log("\n理论：每期期望回款", expP.toFixed(2), "元（成本 252，返奖率", (expP / 252 * 100).toFixed(2) + "%）");
console.log("理论：9 码全中概率 =", ((comb(20, 9) * comb(60, 0)) / comb(80, 9) * 100).toExponential(3) + "%",
  "≈", ((comb(80, 9) / comb(20, 9)) / 10000).toFixed(1), "万期一次");
