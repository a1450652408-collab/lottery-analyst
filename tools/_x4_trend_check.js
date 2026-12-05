#!/usr/bin/env node
/* 选四·每区一个「走势」档诊断：为什么推荐老是上期开出的号？
   复刻 index.html 的 _trendCalc / _trendCmp / _x4PickTrend，跑两套口径做对照。
   用法：node tools/_x4_trend_check.js [data/kl8_500.json] */
"use strict";
const fs = require("fs");
const path = require("path");

const FILE = process.argv[2] || path.join(__dirname, "..", "data", "kl8_500.json");
const data = JSON.parse(fs.readFileSync(FILE, "utf8"));
const getNums = it => (it && (it.n || it.nums || it.red)) || [];

/* ===== index.html 原样复刻 ===== */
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
    for (let i = 0; i < W; i++) { if (win[i][n]) started = true; else if (!started) gap++; }
    for (let i = 0; i < W; i++) { if (win[i][n]) streak++; else break; }
    const rp = cur[n] ? 1 : 0;
    const lh = (cur[n - 1] || cur[n + 1]) ? 1 : 0;
    const xl = ((cur[n - 1] && prev[n - 2]) || (cur[n + 1] && prev[n + 2])) ? 1 : 0;
    const ex = ((cur[n + 1] && cur[n + 2]) || (cur[n - 2] && cur[n - 1])) ? 1 : 0;
    const stn = streak >= 2 ? 1 : 0;
    s[n] = rp + lh + ex + xl + stn;
    det[n] = { gap, streak, rep: rp };
  }
  return { s, det, W };
}
function trendCmp(a, b, A) {
  let d = (A.s[b] || 0) - (A.s[a] || 0);
  if (d) return d;
  d = ((A.det[b] || {}).streak || 0) - ((A.det[a] || {}).streak || 0);
  return d || (a - b);
}
const ZONES = [[1, 20], [21, 40], [41, 60], [61, 80]];
const prize = h => (h >= 4 ? 93 : h === 3 ? 5 : h === 2 ? 3 : 0);

/* 现状：每区取形状数最高的号 */
function pickAllowRepeat(off) {
  const T = trendCalc(data, off), out = [];
  for (const [a, b] of ZONES) {
    let best = a;
    for (let n = a; n <= b; n++) if (trendCmp(n, best, T) < 0) best = n;
    out.push(best);
  }
  return out.sort((x, y) => x - y);
}
/* 方案 B：排除上期刚开出的号（漏 0），每区从剩下的里取形状数最高的 */
function pickNoRepeat(off) {
  const T = trendCalc(data, off), out = [];
  for (const [a, b] of ZONES) {
    let best = 0;
    for (let n = a; n <= b; n++) {
      if (T.det[n].gap === 0) continue;
      if (!best || trendCmp(n, best, T) < 0) best = n;
    }
    out.push(best || a);
  }
  return out.sort((x, y) => x - y);
}
const hitOf = (picks, draw) => picks.filter(n => draw.has(n)).length;

/* ===== 1. 全历史逐期 walk-forward：锚点 = 该期之前的那一期 ===== */
function walkForward(picker) {
  let n = 0, h4 = 0, h3 = 0, h2 = 0, back = 0, allRep = 0, repSum = 0;
  const hist = [];
  for (let i = 0; i + 31 <= data.length; i++) {
    const picks = picker(i + 1);
    const drawArr = getNums(data[i]);
    const draw = new Set(drawArr);
    const h = hitOf(picks, draw);
    const prevDraw = new Set(getNums(data[i + 1]));
    const rep = picks.filter(x => prevDraw.has(x)).length;
    repSum += rep;
    if (rep === 4) allRep++;
    n++; back += prize(h); hist.push(h);
    if (h === 4) h4++; else if (h === 3) h3++; else if (h === 2) h2++;
  }
  return { n, h4, h3, h2, back, allRep, repAvg: repSum / n, hist };
}
/* ===== 2. 与页面 _x4BT 同口径：不重叠 30 期一块，每块固定 4 号追 30 期 ===== */
function blockTest(picker) {
  let months = 0, prizeSum = 0, h4 = 0, h3 = 0, h2 = 0, winMonths = 0;
  let s = 29;
  while (s + 30 < data.length) {
    const picks = picker(s + 1);
    let z = 0, c4 = 0, c3 = 0, c2 = 0;
    for (let k = 0; k < 30; k++) {
      const jj = s - k; if (jj < 0) break;
      const h = hitOf(picks, new Set(getNums(data[jj])));
      z += prize(h);
      if (h === 4) c4++; else if (h === 3) c3++; else if (h === 2) c2++;
    }
    months++; prizeSum += z; h4 += c4; h3 += c3; h2 += c2;
    if (z > 60) winMonths++;
    s += 30;
  }
  return { months, prizeSum, avg: prizeSum / months, net: prizeSum / months - 60, h4, h3, h2, winMonths };
}

const A = walkForward(pickAllowRepeat);
const B = walkForward(pickNoRepeat);
const fmt = x => (x >= 0 ? "+" : "") + x.toFixed(2);

console.log("数据:", path.basename(FILE), data.length, "期  ", data[data.length - 1].p, "→", data[0].p);
console.log("\n=== 全历史逐期 walk-forward（每期都用当期之前 30 期选号，无前视）===");
for (const [tag, R] of [["A 现状（允许重号）", A], ["B 排除漏0（避开重号）", B]]) {
  console.log(`${tag}`);
  console.log(`  期数 ${R.n} · 中4 ${R.h4} (${(R.h4 / R.n * 100).toFixed(2)}%) · 中3 ${R.h3} · 中2 ${R.h2}`);
  console.log(`  回款 ${R.back} 元 / 成本 ${R.n * 2} 元 → 净 ${R.back - R.n * 2} 元，回本率 ${(R.back / (R.n * 2) * 100).toFixed(1)}%`);
  console.log(`  4 码全为上期号: ${R.allRep} 期 (${(R.allRep / R.n * 100).toFixed(1)}%) · 平均每期含重号 ${R.repAvg.toFixed(2)} 个`);
}
/* 卡方：中4 次数是否显著差异（简单两比例 z 检验） */
const pA = A.h4 / A.n, pB = B.h4 / B.n, p0 = (A.h4 + B.h4) / (A.n + B.n);
const se = Math.sqrt(p0 * (1 - p0) * (1 / A.n + 1 / B.n));
const z = (pB - pA) / se;
console.log(`\n中4 率差异 z = ${z.toFixed(2)}（|z| < 1.96 即统计上分不出高下）`);

console.log("\n=== 与页面「49 个月实测」同口径（不重叠 30 期一块）===");
for (const [tag, picker] of [["A 现状", pickAllowRepeat], ["B 避开重号", pickNoRepeat]]) {
  const R = blockTest(picker);
  console.log(`${tag}: ${R.months} 块 · 中4 ${R.h4} 次 · 中3 ${R.h3} · 中2 ${R.h2} · 月均回款 ${R.avg.toFixed(2)} · 净 ${fmt(R.net)} · 盈利月 ${R.winMonths}/${R.months}`);
}

/* ===== 3. 关键：页面「走势」档推荐号每天变 → 追号详情每天清零重算 ===== */
console.log("\n=== 月内稳定性 ===");
const cur = pickAllowRepeat(0);
console.log("今日 pickTrend(0) =", cur.join(","), " ← 锚点 data[0]=" + data[0].p + "，明天开奖后就变");
console.log("若锚点改为「当月1号之前最后一期」则整月不变；本月现值为:",
  (() => {
    const ym = "2026-12";
    let idx = data.findIndex(it => String(it.d).slice(0, 7) < ym);
    return idx < 0 ? "n/a" : pickAllowRepeat(idx).join(",") + "  (锚点 " + data[idx].p + ")";
  })());
