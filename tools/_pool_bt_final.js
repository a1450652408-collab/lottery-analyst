/* 最终版回测：四张 21 组卡「号池前 10 vs 前 20」的一等奖对照
   要点：21 组共用同一批号，各注不是独立事件（方差明显大于泊松），
       所以 z 值必须用「实测方差」而不是泊松方差 —— 否则会把运气读成优势。
   用法: node _pool_bt_final.js */
const fs = require("fs");
const vt = fs.readFileSync(__dirname + "/_tw_verify.js", "utf8");
eval(vt.slice(vt.indexOf("function getNums(item) {"), vt.indexOf("/* ==== 以上为原样拷贝 ==== */")));

const data = JSON.parse(fs.readFileSync(__dirname + "/../data/kl8_500.json", "utf8"));
const dn = data.map(d => getNums(d));
const comb = (n, r) => { if (r < 0 || r > n || n < 0) return 0; let v = 1; for (let i = 0; i < r; i++) v = v * (n - i) / (i + 1); return Math.round(v); };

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

const ranks = [];
for (let li = 0; li + 5 < data.length; li++) {
  const T = _trendCalc(data, li + 1), o = [];
  for (let i = 1; i <= 80; i++) o.push(i);
  o.sort((a, b) => _trendCmp(a, b, T));
  ranks.push(o);
}
const R = ranks.length;

const PL = [
  { K: 2, M: 3, nm: "选二·3码", pay: { 2: 19 } },
  { K: 3, M: 4, nm: "选三·4码", pay: { 3: 52, 2: 3 } },
  { K: 4, M: 5, nm: "选四·5码", pay: { 4: 93, 3: 5, 2: 3 } },
  { K: 6, M: 7, nm: "选六·7码", pay: { 6: 2880, 5: 30, 4: 10, 3: 3 } }
];

function run(pl, pool) {
  const jkPer = [], winPer = [];
  let pz = 0, u = 0;
  for (let li = 0; li < R; li++) {
    const gs = uniq(build(ranks[li].slice(0, pool), pool, pl.M, 21));
    u = gs.length;
    const ds = new Set(dn[li]);
    let j = 0, s = 0;
    for (const g of gs) {
      let m = 0; for (const x of g) if (ds.has(x)) m++;
      let p = 0;
      for (const lv of Object.keys(pl.pay).map(Number)) p += comb(m, lv) * comb(pl.M - m, pl.K - lv) * pl.pay[lv];
      j += comb(m, pl.K);
      s += p;
    }
    jkPer.push(j); winPer.push(s > 0 ? 1 : 0); pz += s;
  }
  const bets = u * comb(pl.M, pl.K), cost = bets * 2;
  const mean = jkPer.reduce((a, b) => a + b, 0) / R;
  const varr = jkPer.reduce((s, x) => s + (x - mean) ** 2, 0) / (R - 1);
  const p1 = comb(20, pl.K) / comb(80, pl.K);
  const theo = bets * R * p1;
  const infl = mean > 0.02 ? varr / mean : 1;              /* 方差膨胀系数 */
  const sdEff = Math.sqrt(theo * infl);                    /* 用膨胀后的方差 */
  return { u, bets, cost, jk: jkPer.reduce((a, b) => a + b, 0), mean, theo, infl, sdEff,
    z: (jkPer.reduce((a, b) => a + b, 0) - theo) / sdEff,
    jkp: jkPer.filter(x => x > 0).length, win: winPer.reduce((a, b) => a + b, 0),
    pz, ret: pz / (cost * R), perYuan: jkPer.reduce((a, b) => a + b, 0) / (cost * R) * 100 };
}

const P = (s, n) => String(s).padEnd(n);
const Nn = (v, n) => String(v).padStart(n);

console.log("回测 " + R + " 期（" + data[R].p + " → " + data[0].p + "）· 去重后按实际注数计成本 · 单注 2 元\n");
console.log("玩法       池   不同组  注/期  成本/期   撞头奖期数   头奖注数   每百元头奖注   返奖率   净");
console.log("-".repeat(98));
const all = [];
for (const pl of PL) {
  for (const pool of [10, 20]) {
    const s = run(pl, pool);
    all.push({ pl, pool, s });
    console.log(P(pl.nm, 10) + Nn(pool, 3) + Nn(s.u, 8) + Nn(s.bets, 7) + Nn(s.cost, 9) +
      Nn(s.jkp, 13) + Nn(s.jk, 11) + Nn(s.perYuan.toFixed(3), 15) +
      Nn((s.ret * 100).toFixed(1) + "%", 8) + Nn(Math.round(s.pz - s.cost * R).toLocaleString(), 12));
  }
  console.log("");
}

console.log("== 差异显著性：用「考虑票间相关后」的标准差算 z ==");
console.log("玩法       池  实测注数  理论期望   方差膨胀  有效σ    z 值     判定");
for (const r of all) {
  const s = r.s;
  const verdict = Math.abs(s.z) >= 2 ? (s.z > 0 ? "显著偏高" : "显著偏低") : "与理论无差别（运气范围）";
  console.log(P(r.pl.nm, 10) + Nn(r.pool, 3) + Nn(s.jk, 9) + Nn(s.theo.toFixed(1), 10) +
    Nn(s.infl.toFixed(1) + "×", 10) + Nn(s.sdEff.toFixed(1), 8) +
    Nn((s.z >= 0 ? "+" : "") + s.z.toFixed(2), 8) + "   " + verdict);
}

console.log("\n== 单注头奖概率（与池大小无关，只由玩法决定）==");
for (const pl of PL) console.log("  " + P(pl.nm, 10) + "P(全中 " + pl.K + ") = C(20," + pl.K + ")/C(80," + pl.K + ") = " + (comb(20, pl.K) / comb(80, pl.K) * 100).toFixed(5) + "%");

console.log("\n== 榜单到底有没有预测力 ==");
let h10 = 0, h20 = 0;
for (let li = 0; li < R; li++) {
  const ds = new Set(dn[li]);
  h10 += ranks[li].slice(0, 10).filter(n => ds.has(n)).length;
  h20 += ranks[li].slice(0, 20).filter(n => ds.has(n)).length;
}
console.log("  榜前10 平均命中 " + (h10 / R).toFixed(3) + "/10（随机 2.500，偏离 " + ((h10 / R / 2.5 - 1) * 100).toFixed(2) + "%）");
console.log("  榜前20 平均命中 " + (h20 / R).toFixed(3) + "/20（随机 5.000，偏离 " + ((h20 / R / 5 - 1) * 100).toFixed(2) + "%）");
