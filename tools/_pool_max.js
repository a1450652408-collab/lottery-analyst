#!/usr/bin/env node
/* 快乐8「走势榜前 M 个号」历史命中回测（M 可调，默认跑 9 / 10 / 12 三档对照）
   同一张榜（形状数 → 连出 → 小号）取前 M 名，回放全部历史，看每期中了几个。
   两个常见包装各自算账：
     · 选五 M 码复式 —— C(M,5) 注；中5=1000 / 中4=20 / 中3=3
     · 选十 M 码复式 —— C(M,10) 注（M≥10）；中10=500万 / 中9=8000 / 中8=800 / 中7=80 / 中6=5 / 中5=3 / 全不中=2
   用法：node tools/_pool_max.js             → 9 / 10 / 12 三档
        node tools/_pool_max.js 12          → 只跑 12
        node tools/_pool_max.js 9 10 12 15  → 自定义 */
"use strict";
const fs = require("fs");
const path = require("path");

const FILE = path.join(__dirname, "..", "data", "kl8_500.json");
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
    let streak = 0;
    for (let i = 0; i < W; i++) { if (win[i][n]) streak++; else break; }
    const rp = cur[n] ? 1 : 0;
    const lh = (cur[n - 1] || cur[n + 1]) ? 1 : 0;
    const xl = ((cur[n - 1] && prev[n - 2]) || (cur[n + 1] && prev[n + 2])) ? 1 : 0;
    const ex = ((cur[n + 1] && cur[n + 2]) || (cur[n - 2] && cur[n - 1])) ? 1 : 0;
    s[n] = rp + lh + ex + xl + (streak >= 2 ? 1 : 0);
    det[n] = { streak };
  }
  return { s, det, W };
}
function trendCmp(a, b, A) {
  let d = (A.s[b] || 0) - (A.s[a] || 0);
  if (d) return d;
  d = ((A.det[b] || {}).streak || 0) - ((A.det[a] || {}).streak || 0);
  return d || (a - b);
}

const comb = (n, r) => {
  if (r < 0 || r > n || n < 0) return 0;
  let v = 1;
  for (let i = 0; i < r; i++) v = (v * (n - i)) / (i + 1);
  return Math.round(v);
};
const PAY5 = { 5: 1000, 4: 20, 3: 3 };
const PAY10 = { 10: 5000000, 9: 8000, 8: 800, 7: 80, 6: 5, 5: 3, 0: 2 };
const pz5 = (m, M) => [5, 4, 3].reduce((s, j) => s + comb(m, j) * comb(M - m, 5 - j) * PAY5[j], 0);
const pz10 = (m, M) => Object.keys(PAY10).map(Number).reduce((s, j) => s + comb(m, j) * comb(M - m, 10 - j) * PAY10[j], 0);

/* 榜单全历史只算一次，各档共用 */
const RANKS = [], DRAWS = [];
for (let li = 0; li + 5 < data.length; li++) {
  const T = trendCalc(data, li + 1);
  const ord = [];
  for (let q = 1; q <= 80; q++) ord.push(q);
  ord.sort((a, b) => trendCmp(a, b, T));
  RANKS.push(ord);
  DRAWS.push({ p: data[li].p, d: data[li].d, set: new Set(getNums(data[li])) });
}

const Ms = process.argv.slice(2).map(Number).filter(x => x >= 2 && x <= 20);
const TARGETS = Ms.length ? Ms : [9, 10, 12];

console.log("数据", data.length, "期 · 回放", RANKS.length, "期（每期只用当期之前的走势榜，无前视）\n");

for (const M of TARGETS) {
  const dist = new Array(M + 1).fill(0);
  let n = 0, sum5 = 0, sum10 = 0, best = { m: -1 }, rows = [];
  const c5 = comb(M, 5) * 2, c10 = M >= 10 ? comb(M, 10) * 2 : 0;
  for (let li = 0; li < RANKS.length; li++) {
    const picks = RANKS[li].slice(0, M);
    const m = picks.filter(x => DRAWS[li].set.has(x)).length;
    dist[m]++; n++;
    const a5 = pz5(m, M), a10 = M >= 10 ? pz10(m, M) : 0;
    sum5 += a5; sum10 += a10;
    if (m > best.m) best = { m, p: DRAWS[li].p, d: DRAWS[li].d, set: DRAWS[li].set, picks: picks.slice(), a5, a10 };
    if (m >= Math.max(7, M - 5)) rows.push({ p: DRAWS[li].p, d: DRAWS[li].d, m, a5, a10 });
  }
  const T80 = comb(80, M), hyp = m => (comb(20, m) * comb(60, M - m)) / T80;

  console.log("=".repeat(66));
  console.log(`【榜前 ${M} 个号】选五${M}码复式 ${comb(M, 5)} 注 / ${c5} 元/期` + (M >= 10 ? ` · 选十${M}码复式 ${comb(M, 10)} 注 / ${c10} 元/期` : ""));
  console.log("=".repeat(66));
  console.log(" 中 | 实际期数 |  占比   | 理论期望");
  for (let m = M; m >= 0; m--) {
    if (!dist[m] && hyp(m) * n < 0.001) continue;
    console.log(` ${String(m).padStart(2)} | ${String(dist[m]).padStart(8)} | ${(dist[m] / n * 100).toFixed(3).padStart(6)}% | ${(hyp(m) * n).toFixed(3).padStart(7)}  ${"█".repeat(Math.min(40, Math.round(dist[m] / n * 120)))}`);
  }
  const mode = dist.indexOf(Math.max(...dist));
  console.log(`\n  ▸ 最常见：中 ${mode} 个（${dist[mode]} 期，${(dist[mode] / n * 100).toFixed(1)}%）`);
  console.log(`  ▸ 历史最高：中 ${best.m} 个 · ${best.p} ${best.d}`);
  console.log(`     选码 ${best.picks.slice().sort((a, b) => a - b).join(",")}`);
  console.log(`     当期 ${[...best.set].sort((a, b) => a - b).join(",")}`);
  console.log(`     若打选五复式 ${best.a5.toLocaleString()} 元` + (M >= 10 ? ` / 选十复式 ${best.a10.toLocaleString()} 元` : ""));
  const net5 = sum5 - n * c5;
  console.log(`\n  ▸ 选五复式累计：回款 ${sum5.toLocaleString()} / 成本 ${(n * c5).toLocaleString()} → 净 ${net5.toLocaleString()}，回本 ${(sum5 / (n * c5) * 100).toFixed(2)}%`);
  let e5 = 0; for (let m = 0; m <= M; m++) e5 += hyp(m) * pz5(m, M);
  console.log(`     理论期望 ${e5.toFixed(2)} 元/期 → 返奖率 ${(e5 / c5 * 100).toFixed(2)}%`);
  if (M >= 10) {
    const net10 = sum10 - n * c10;
    console.log(`  ▸ 选十复式累计：回款 ${sum10.toLocaleString()} / 成本 ${(n * c10).toLocaleString()} → 净 ${net10.toLocaleString()}，回本 ${(sum10 / (n * c10) * 100).toFixed(2)}%`);
    let e10 = 0; for (let m = 0; m <= M; m++) e10 += hyp(m) * pz10(m, M);
    console.log(`     理论期望 ${e10.toFixed(2)} 元/期 → 返奖率 ${(e10 / c10 * 100).toFixed(2)}%`);
  }
  console.log(`  ▸ 理论：${M} 个全中 ${(hyp(M) * 100).toExponential(2)}% ≈ ${(1 / hyp(M) / 10000).toFixed(0)} 万期一次`);
  console.log(`  ▸ 高命中期次（≥${Math.max(7, M - 5)} 个）：${rows.length ? "" : "无"}`);
  rows.forEach(r => console.log(`     ${r.p} ${r.d}  中${r.m}  选五 ${r.a5.toLocaleString()} 元` + (M >= 10 ? ` / 选十 ${r.a10.toLocaleString()} 元` : "")));
  console.log("");
}
