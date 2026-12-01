/* 补充检验：把 1495 期切成前后两半，看「前10 vs 前20」的差异是否稳定；
   并算「每注一等奖率」，把「买得更多」和「押得更准」分开。
   用法: node _pool_check2.js */
const fs = require("fs");
const vtext = fs.readFileSync(__dirname + "/_tw_verify.js", "utf8");
eval(vtext.slice(vtext.indexOf("function getNums(item) {"), vtext.indexOf("/* ==== 以上为原样拷贝 ==== */")));

const data = JSON.parse(fs.readFileSync(__dirname + "/../data/kl8_500.json", "utf8"));
const dataNums = data.map(d => getNums(d));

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
function uniqOf(gs) { const s = new Set(gs.map(g => g.join(","))); return [...gs.filter((g, i) => !s.has("__") && s.has(g.join(",")) && (s.delete(g.join(",")), true))]; }
function score(codes, dset, M, K, pays) {
  let m = 0; for (const c of codes) if (dset.has(c)) m++;
  let pz = 0, jk = 0;
  for (const j of Object.keys(pays).map(Number)) { const c = comb(m, j) * comb(M - m, K - j); if (j === K) jk = c; pz += c * pays[j]; }
  return { m, pz, jk };
}

/* 榜单：每期都算，切一半 */
const ranks = [];
for (let li = 0; li + 5 < data.length; li++) {
  const T = _trendCalc(data, li + 1), o = [];
  for (let i = 1; i <= 80; i++) o.push(i);
  o.sort((a, b) => _trendCmp(a, b, T));
  ranks.push({ p: data[li].p, o });
}
const R = ranks.length;
const MID = Math.floor(R / 2);

function stat(pl, K, pool, a, b) {  /* 区间 [a,b) */
  let jk = 0, pz = 0, win = 0, u = 0;
  for (let li = a; li < b; li++) {
    const src = ranks[li].o.slice(0, pool);
    const gs = build(src, pool, pl.m, 21);
    const seen = new Set(), ug = [];
    for (const g of gs) { const k = g.join(","); if (!seen.has(k)) { seen.add(k); ug.push(g); } }
    u = ug.length;
    const dset = new Set(dataNums[li]);
    let s0 = 0, j0 = 0;
    for (const g of ug) { const r = score(g, dset, pl.m, pl.k, pl.pays); s0 += r.pz; j0 += r.jk; }
    pz += s0; if (s0 > 0) win++; jk += j0;
  }
  return { jk, pz, win, u, n: b - a };
}

const PLAYS = [
  { k: 2, m: 3, nm: "选二·3码" , pays: { 2: 19 } },
  { k: 3, m: 4, nm: "选三·4码" , pays: { 3: 52, 2: 3 } },
  { k: 4, m: 5, nm: "选四·5码" , pays: { 4: 93, 3: 5, 2: 3 } },
  { k: 6, m: 7, nm: "选六·7码" , pays: { 6: 2880, 5: 30, 4: 10, 3: 3 } }
];

const pad = (s, n) => String(s).padEnd(n);
const num = (v, n) => String(v).padStart(n);

console.log("== 分半检验：只买去重组合，前后两半各算一遍 ==");
console.log("   （前半 " + ranks[MID - 1].p + "~" + ranks[0].p + " 共 " + MID + " 期；后半 " + ranks[R - 1].p + "~" + ranks[MID].p + " 共 " + (R - MID) + " 期）\n");

for (const pl of PLAYS) {
  const per = comb(pl.m, pl.k);
  console.log("── " + pl.nm + "（每组 " + per + " 注）");
  console.log("  " + pad("段", 8) + pad("池", 6) + num("注/期", 7) + num("头奖注/期", 12) +
    num("每注头奖率", 12) + num("理论值", 8) + num("有奖率", 8) + num("回收率", 8));
  const theo = 0;
  for (const seg of [["前半", 0, MID], ["后半", MID, R], ["全量", 0, R]]) {
    for (const pool of [10, 20]) {
      const s = stat(pl, pl.k, pool, seg[1], seg[2]);
      const bets = s.u * per;
      const rate = bets ? s.jk / (bets * s.n) : 0;
      /* 单注中头奖理论值：C(20,k)*C(60,m-k)/C(80,m) 但要按注算 —— 每注就是一次 k 选全部命中
         即 C(20,k)/C(80,k) */
      const theoK = comb(20, pl.k) / comb(80, pl.k);
      console.log("  " + pad(seg[0], 8) + pad(pool, 6) + num(bets, 7) +
        num((s.jk / s.n).toFixed(2), 12) +
        num((rate * 100).toFixed(3) + "%", 12) +
        num((theoK * 100).toFixed(3) + "%", 8) +
        num((s.win / s.n * 100).toFixed(2) + "%", 8) +
        num((s.pz / (bets * 2 * s.n) * 100).toFixed(1) + "%", 8));
    }
  }
  console.log("");
}

/* ===== 头奖注数 / 元 ===== */
console.log("== 每 100 元能买到多少「一等奖注」（全量 1495 期，去重后按实际注数算）==");
console.log("  " + pad("玩法", 10) + num("前10: 注数/期", 14) + num("头奖注/期", 11) + num("每百元", 9) +
  num("前20: 注数/期", 14) + num("头奖注/期", 11) + num("每百元", 9) + num("差", 8));
for (const pl of PLAYS) {
  const per = comb(pl.m, pl.k);
  const a = stat(pl, pl.k, 10, 0, R), b = stat(pl, pl.k, 20, 0, R);
  const ba = a.u * per, bb = b.u * per;
  const ja = a.jk / a.n, jb = b.jk / b.n;
  const ra = ja / (ba * 2) * 100, rb = jb / (bb * 2) * 100;
  console.log("  " + pad(pl.nm, 10) + num(ba, 14) + num(ja.toFixed(2), 11) + num(ra.toFixed(2), 9) +
    num(bb, 14) + num(jb.toFixed(2), 11) + num(rb.toFixed(2), 9) +
    num(((rb / ra - 1) * 100).toFixed(2) + "%", 8));
}
