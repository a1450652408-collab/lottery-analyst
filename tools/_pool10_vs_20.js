/* 回测 v2：四张 21 组卡，号池取「榜单前 10」还是「榜单前 20」。
   关键：前 10 池 + 步长 17，21 组会绕回 → 大量重复组，实付 21 组只有 10 个不同组合，
   所以「一等奖注数」会被重复计数骗到。这里同时给两个口径：
     A. 实付 21 组（含重复）—— 页面现在就是这么买的
     B. 去重后只买 U 注  —— 同样的组合，不花冤枉钱
   并给随机基准，判断走势榜单到底有没有预测力。
   用法: node _pool10_vs_20.js */
const fs = require("fs");

const vtext = fs.readFileSync(__dirname + "/_tw_verify.js", "utf8");
eval(vtext.slice(vtext.indexOf("function getNums(item) {"), vtext.indexOf("/* ==== 以上为原样拷贝 ==== */")));

const data = JSON.parse(fs.readFileSync(__dirname + "/../data/kl8_500.json", "utf8"));
const dataNums = data.map(d => getNums(d));

function comb(n, r) {
  if (r < 0 || r > n || n < 0) return 0;
  let v = 1;
  for (let i = 0; i < r; i++) v = v * (n - i) / (i + 1);
  return Math.round(v);
}
/* 与页面一致：21 组，步长 17，第 21 组改 13 */
function build(src, POOL, M, N) {
  const out = [];
  for (let gi = 0; gi < N; gi++) {
    const t = [], st = (gi === 20) ? 13 : 17;
    for (let j = 0; j < M; j++) t.push(src[(gi + j * st) % POOL]);
    out.push(t.slice().sort((a, b) => a - b));
  }
  return out;
}
function scoreGroup(codes, dset, M, K, pays) {
  let m = 0;
  for (const c of codes) if (dset.has(c)) m++;   /* Set 必须用 has()，dset[c] 永远是 undefined */
  let pz = 0, jk = 0;
  for (const j of Object.keys(pays).map(Number)) {
    const c = comb(m, j) * comb(M - m, K - j);
    if (j === K) jk = c;
    pz += c * pays[j];
  }
  return { m, pz, jk };
}

/* 榜单只算一次 */
const ranks = [];
for (let li = 0; li + 5 < data.length; li++) {
  const T = _trendCalc(data, li + 1), o = [];
  for (let i = 1; i <= 80; i++) o.push(i);
  o.sort((a, b) => _trendCmp(a, b, T));
  const ds = new Set(dataNums[li]);
  const h = o.slice(0, 30).filter(n => ds.has(n));
  ranks.push({ p: data[li].p, o, hit: h.length, hits: h });
}
const R = ranks.length;

/* 随机基线：同池大小、同组结构，30 次取均值 */
let seed = 1;
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
function randPool(k) { const a = []; for (let i = 1; i <= 80; i++) a.push(i); const o = []; for (let i = 0; i < k; i++) o.push(a.splice(Math.floor(rnd() * a.length), 1)[0]); return o; }

const PLAYS = [
  { k: 2, m: 3, nm: "选二 3码", pays: { 2: 19 } },
  { k: 3, m: 4, nm: "选三 4码", pays: { 3: 52, 2: 3 } },
  { k: 4, m: 5, nm: "选四 5码", pays: { 4: 93, 3: 5, 2: 3 } },
  { k: 6, m: 7, nm: "选六 7码", pays: { 6: 2880, 5: 30, 4: 10, 3: 3 } }
];
const N = 21;

function evaluate(poolOf, pl) {
  /* poolOf(li) 返回该期的号池数组 */
  let jkRaw = 0, jkUniq = 0, jkPeriodsRaw = 0, jkPeriodsUniq = 0;
  let winPeriods = 0, sumRaw = 0, sumUniq = 0, best = 0;
  const lv = {};
  for (const j of Object.keys(pl.pays).map(Number)) lv[j] = 0;
  let U = 0;

  for (let li = 0; li < R; li++) {
    const src = poolOf(li);
    const gs = build(src, src.length, pl.m, N);
    const seen = new Set(), uniqGroups = [];
    for (const g of gs) { const key = g.join(","); if (!seen.has(key)) { seen.add(key); uniqGroups.push(g); } }
    U = uniqGroups.length;
    const dset = new Set(dataNums[li]);
    let rawSum = 0, rawJk = 0, uSum = 0, uJk = 0;
    for (const g of gs) { const s = scoreGroup(g, dset, pl.m, pl.k, pl.pays); rawSum += s.pz; rawJk += s.jk; }
    for (const g of uniqGroups) { const s = scoreGroup(g, dset, pl.m, pl.k, pl.pays); uSum += s.pz; uJk += s.jk; }
    jkRaw += rawJk; jkUniq += uJk;
    if (rawJk > 0) jkPeriodsRaw++;
    if (uJk > 0) jkPeriodsUniq++;
    if (rawSum > 0) winPeriods++;
    sumRaw += rawSum; sumUniq += uSum;
    if (uSum > best) best = uSum;
  }
  return { U, jkRaw, jkUniq, jkPeriodsRaw, jkPeriodsUniq, winPeriods, sumRaw, sumUniq, best, lv, R };
}

const pad = (s, n) => String(s).padEnd(n);
const num = (v, n) => String(v).padStart(n);

/* ===== 1. 榜单前 10 / 前 20 里，实际开出几个 ===== */
console.log("== 榜单里实际命中几个号（" + R + " 期均值）==");
[10, 15, 20, 30].forEach(k => {
  let s = 0;
  for (let li = 0; li < R; li++) s += ranks[li].o.slice(0, k).filter(n => dataNums[li].includes(n)).length;
  const avg = s / R, exp = 20 * k / 80;
  console.log("  前" + pad(k, 3) + " 实测 " + avg.toFixed(3) + " / " + k +
    "  随机期望 " + exp.toFixed(2) + "  密度 " + (avg / k * 100).toFixed(2) + "%" +
    "  偏离 " + ((avg / exp - 1) * 100).toFixed(2) + "%");
});

/* ===== 2. 重复组情况 ===== */
console.log("\n== 21 组里有几个不同组合 ==");
[10, 12, 15, 20, 25, 30].forEach(k => {
  const src = ranks[0].o.slice(0, k);
  const gs = build(src, k, 3, N);
  const u = new Set(gs.map(g => g.join(",")));
  console.log("  池 " + pad(k, 3) + " 选二3码：21 组 → " + u.size + " 个不同组合（重复 " + (N - u.size) + "）" +
    " · 实付 " + (21 * 3) + " 注 / 有效 " + (u.size * 3) + " 注");
});

/* ===== 3. 四种方案对照 ===== */
console.log("\n" + "=".repeat(96));
console.log("四条方案：走势前10 / 走势前20 / 随机前10 / 随机前20（随机为 30 次均值）");
console.log("=".repeat(96));

for (const pl of PLAYS) {
  const trend10 = evaluate(li => ranks[li].o.slice(0, 10), pl);
  const trend20 = evaluate(li => ranks[li].o.slice(0, 20), pl);

  let acc10 = null, acc20 = null;
  const TR = 30;
  for (let t = 0; t < TR; t++) {
    seed = 2468 + t * 7919;
    const r10 = evaluate(() => randPool(10), pl);
    const r20 = evaluate(() => randPool(20), pl);
    if (!acc10) { acc10 = { ...r10, lv: { ...r10.lv } }; acc20 = { ...r20, lv: { ...r20.lv } }; }
    else {
      acc10.jkRaw += r10.jkRaw; acc10.jkUniq += r10.jkUniq; acc10.jkPeriodsRaw += r10.jkPeriodsRaw;
      acc10.jkPeriodsUniq += r10.jkPeriodsUniq; acc10.winPeriods += r10.winPeriods;
      acc10.sumRaw += r10.sumRaw; acc10.sumUniq += r10.sumUniq;
      acc20.jkRaw += r20.jkRaw; acc20.jkUniq += r20.jkUniq; acc20.jkPeriodsRaw += r20.jkPeriodsRaw;
      acc20.jkPeriodsUniq += r20.jkPeriodsUniq; acc20.winPeriods += r20.winPeriods;
      acc20.sumRaw += r20.sumRaw; acc20.sumUniq += r20.sumUniq;
    }
  }
  const avgR = r => ({ U: r.U, jkRaw: r.jkRaw / TR, jkUniq: r.jkUniq / TR, jkPeriodsRaw: r.jkPeriodsRaw / TR,
    jkPeriodsUniq: r.jkPeriodsUniq / TR, winPeriods: r.winPeriods / TR, sumRaw: r.sumRaw / TR, sumUniq: r.sumUniq / TR });
  const rand10 = avgR(acc10), rand20 = avgR(acc20);

  console.log("\n── " + pl.nm + " · 21 组  单注 2 元");
  console.log("  " + pad("方案", 11) + num("不同组合", 9) + num("一等奖期", 9) + num("一等奖注", 9) +
    num("有奖率", 8) + num("实付成本", 10) + num("总奖金", 10) + num("净", 10) + num("每百元回收", 11));

  const row = (tag, r, jkP, jkN, sum, costTickets) => {
    const cost = costTickets * 2 * R;
    console.log("  " + pad(tag, 11) + num(r.U, 9) + num(Math.round(jkP), 9) + num(Math.round(jkN), 9) +
      num((r.winPeriods / R * 100).toFixed(2) + "%", 8) + num(cost.toLocaleString(), 10) +
      num(Math.round(sum).toLocaleString(), 10) + num(Math.round(sum - cost).toLocaleString(), 10) +
      num((sum / cost * 100).toFixed(1), 11));
  };

  /* A：实付 21 组（含重复） */
  row("走势前10·21组", trend10, trend10.jkPeriodsRaw, trend10.jkRaw, trend10.sumRaw, N * comb(pl.m, pl.k));
  row("走势前20·21组", trend20, trend20.jkPeriodsRaw, trend20.jkRaw, trend20.sumRaw, N * comb(pl.m, pl.k));
  row("随机前10·21组", rand10, rand10.jkPeriodsRaw, rand10.jkRaw, rand10.sumRaw, N * comb(pl.m, pl.k));
  row("随机前20·21组", rand20, rand20.jkPeriodsRaw, rand20.jkRaw, rand20.sumRaw, N * comb(pl.m, pl.k));

  /* B：只买去重后的组合 */
  console.log("  " + "-".repeat(87));
  row("走势前10·去重", trend10, trend10.jkPeriodsUniq, trend10.jkUniq, trend10.sumUniq, trend10.U * comb(pl.m, pl.k));
  row("走势前20·去重", trend20, trend20.jkPeriodsUniq, trend20.jkUniq, trend20.sumUniq, trend20.U * comb(pl.m, pl.k));
}

/* ===== 4. 池大小扫描（只买去重，避免重复干扰）===== */
console.log("\n" + "=".repeat(96));
console.log("池大小扫描 · 只买去重组合（每期按实际注数计成本）");
console.log("=".repeat(96));
const KS = [10, 12, 14, 16, 18, 20, 24, 30];
for (const pl of PLAYS) {
  console.log("\n── " + pl.nm);
  console.log("  " + pad("池", 5) + num("不同组", 8) + num("注数", 7) + num("成本/期", 9) +
    num("一等奖期", 9) + num("一等奖注", 9) + num("有奖率", 8) + num("回收率", 8) + num("净", 11));
  for (const k of KS) {
    const r = evaluate(li => ranks[li].o.slice(0, k), pl);
    const bets = r.U * comb(pl.m, pl.k), cost = bets * 2;
    console.log("  " + pad(k, 5) + num(r.U, 8) + num(bets, 7) + num(cost, 9) +
      num(r.jkPeriodsUniq, 9) + num(r.jkUniq, 9) +
      num((r.winPeriods / R * 100).toFixed(2) + "%", 8) +
      num((r.sumUniq / (cost * R) * 100).toFixed(1) + "%", 8) +
      num(Math.round(r.sumUniq - cost * R).toLocaleString(), 11));
  }
}
