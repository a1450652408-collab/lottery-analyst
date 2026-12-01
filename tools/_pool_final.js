/* 最终结论表：四张 21 组卡 · 号池「前 10」vs「前 20」的一等奖对照
   —— 去重后按实际注数计成本，附理论期望与 95% 区间，判断差异是不是运气。
   用法: node _pool_final.js */
const fs = require("fs");
const vt = fs.readFileSync(__dirname + "/_tw_verify.js", "utf8");
eval(vt.slice(vt.indexOf("function getNums(item) {"), vt.indexOf("/* ==== 以上为原样拷贝 ==== */")));

const data = JSON.parse(fs.readFileSync(__dirname + "/../data/kl8_500.json", "utf8"));
const dn = data.map(d => getNums(d));
function comb(n, r) { if (r < 0 || r > n || n < 0) return 0; let v = 1; for (let i = 0; i < r; i++) v = v * (n - i) / (i + 1); return Math.round(v); }
function build(src, POOL, M, N) {
  const out = [];
  for (let gi = 0; gi < N; gi++) {
    const t = [], st = (gi === 20) ? 13 : 17;
    for (let j = 0; j < M; j++) t.push(src[(gi + j * st) % POOL]);
    out.push(t.slice().sort((a, b) => a - b));
  }
  return out;
}
const uniq = gs => { const s = new Set(), o = []; for (const g of gs) { const k = g.join(","); if (!s.has(k)) { s.add(k); o.push(g); } } return o; };
function sc(c, ds, M, K, p) {
  let m = 0; for (const x of c) if (ds.has(x)) m++;
  let pz = 0, jk = 0;
  for (const j of Object.keys(p).map(Number)) { const q = comb(m, j) * comb(M - m, K - j); if (j === K) jk = q; pz += q * p[j]; }
  return { pz, jk };
}

const ranks = [];
for (let li = 0; li + 5 < data.length; li++) {
  const T = _trendCalc(data, li + 1), o = [];
  for (let i = 1; i <= 80; i++) o.push(i);
  o.sort((a, b) => _trendCmp(a, b, T));
  ranks.push(o);
}
const R = ranks.length;

const PL = [
  { k: 2, m: 3, nm: "选二·3码", pay: { 2: 19 } },
  { k: 3, m: 4, nm: "选三·4码", pay: { 3: 52, 2: 3 } },
  { k: 4, m: 5, nm: "选四·5码", pay: { 4: 93, 3: 5, 2: 3 } },
  { k: 6, m: 7, nm: "选六·7码", pay: { 6: 2880, 5: 30, 4: 10, 3: 3 } }
];

function stat(pl, pool, mode) {  /* mode: 'trend' | 用随机池 */
  let pz = 0, jk = 0, jkp = 0, win = 0, u = 0, betPer = 0;
  for (let li = 0; li < R; li++) {
    const src = ranks[li].slice(0, pool);
    const gs = uniq(build(src, pool, pl.m, 21));
    u = gs.length; betPer = u * comb(pl.m, pl.k);
    const ds = new Set(dn[li]);
    let s = 0, j = 0;
    for (const g of gs) { const r = sc(g, ds, pl.m, pl.k, pl.pay); s += r.pz; j += r.jk; }
    pz += s; jk += j; if (j > 0) jkp++; if (s > 0) win++;
  }
  const bets = betPer, cost = bets * 2;
  return { u, bets, cost, jk, jkPer: jk / R, jkp, win,
    pz, pzPer: pz / R, ret: pz / (cost * R), perYuan: jk / (cost * R) * 100 };
}

const P = n => String(n).padEnd(10);
const Nn = (v, n) => String(v).padStart(n);

console.log("回放 " + R + " 期（" + data[R].p + " → " + data[0].p + "），去重后按实际注数计成本\n");

console.log("玩法       池  不同组  注/期  成本/期   一等奖期数  一等奖注数  每百元一等奖注  返奖率");
console.log("-".repeat(92));
const rows = [];
for (const pl of PL) {
  for (const pool of [10, 20]) {
    const s = stat(pl, pool);
    const p = comb(20, pl.k) / comb(80, pl.k);
    const theo = s.bets * R * p;
    const sd = Math.sqrt(theo);
    rows.push({ nm: pl.nm, pool, s, theo, lo: theo - 1.96 * sd, hi: theo + 1.96 * sd });
    console.log(P(pl.nm) + Nn(pool, 3) + Nn(s.u, 8) + Nn(s.bets, 7) + Nn(s.cost, 9) +
      Nn(s.jkp + " 期", 12) + Nn(s.jk, 12) + Nn(s.perYuan.toFixed(3), 16) + Nn((s.ret * 100).toFixed(1) + "%", 9));
  }
  console.log("");
}

console.log("== 实测一等奖注数 vs 理论期望（判断差异是不是运气）==");
console.log("玩法       池  实测注数  理论期望   95% 区间      实测/理论");
for (const r of rows) {
  const ratio = r.s.jk / r.theo;
  const z = (r.s.jk - r.theo) / Math.sqrt(r.theo);
  console.log(P(r.nm) + Nn(r.pool, 3) + Nn(r.s.jk, 9) + Nn(r.theo.toFixed(2), 10) +
    Nn(Math.max(0, Math.round(r.lo)) + "~" + Math.round(r.hi), 15) +
    Nn((ratio * 100).toFixed(1) + "%  (" + (z >= 0 ? "+" : "") + z.toFixed(1) + "σ)", 14));
}

console.log("\n== 结论用的三句话 ==");
console.log("1. 单注中一等奖概率只由玩法决定，与池大小无关：C(20,k)/C(80,k)");
PL.forEach(pl => console.log("     " + P(pl.nm) + (comb(20, pl.k) / comb(80, pl.k) * 100).toFixed(5) + "%"));
console.log("2. 前 20 池的一等奖「注数」更多，是因为买的注数翻倍（63/84/105/147 vs 30/40/50/70）；");
console.log("   换成「每百元一等奖注」，前 10 反而略高（选二 2.99 vs 2.95、选三 0.71 vs 0.69、选四 0.18 vs 0.15）");
console.log("3. 但走势榜单本身没有预测力：前10 命中 2.506/10、前20 命中 4.983/20，随机是 2.500/5.000");
