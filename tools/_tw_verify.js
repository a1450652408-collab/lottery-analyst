/* 复核：index.html 里「选二~选五 · 每档两组」的 8 注号码
   把 _trendCalc / _trendCmp / getNums 原样搬过来，不改一行，算完跟截图对。
   用法: node _tw_verify.js [追加期号,如 2026318] */
const fs = require("fs");

/* ==== 以下三函数与 index.html 完全一致（getNums 100 / _trendCalc 3242 / _trendCmp 3285）==== */
function getNums(item) {
  if (item.n) return item.n;
  return item.r || [];
}
function _trendCalc(src, off) {
  off = off || 0;
  src = src || [];
  var W = Math.min(30, Math.max(0, src.length - off)), i, j, n, st, ns;
  if (!W) return { s: {}, det: {}, zone: [0, 0, 0, 0, 0, 0, 0, 0], W: 0 };
  var win = [];
  for (i = 0; i < W; i++) {
    st = {};
    ns = getNums(src[off + i]);
    for (j = 0; j < ns.length; j++) st[ns[j]] = 1;
    win.push(st);
  }
  var cur = win[0], prev = win[1] || {};
  var zone = [0, 0, 0, 0, 0, 0, 0, 0], kk;
  for (i = 0; i < Math.min(10, W); i++) {
    for (kk in win[i]) { if (win[i].hasOwnProperty(kk)) zone[Math.floor((+kk - 1) / 10)]++; }
  }
  var s = {}, det = {};
  for (n = 1; n <= 80; n++) {
    var c = 0, gap = 0, started = false, streak = 0;
    for (i = 0; i < W; i++) { if (win[i][n]) { c++; started = true; } else if (!started) gap++; }
    for (i = 0; i < W; i++) { if (win[i][n]) streak++; else break; }
    var avg = c ? (W - c) / c : W;
    var rp = cur[n] ? 1 : 0;
    var lh = (cur[n - 1] || cur[n + 1]) ? 1 : 0;
    var xl = ((cur[n - 1] && prev[n - 2]) || (cur[n + 1] && prev[n + 2])) ? 1 : 0;
    var ex = ((cur[n + 1] && cur[n + 2]) || (cur[n - 2] && cur[n - 1])) ? 1 : 0;
    var zc = zone[Math.floor((n - 1) / 10)] || 0;
    var stn = streak >= 2 ? 1 : 0;
    s[n] = rp + lh + ex + xl + stn;
    det[n] = { c: c, gap: gap, avg: avg, diag: lh, xl: xl, ext: ex, rep: rp, zone: zc, streak: streak };
  }
  return { s: s, det: det, zone: zone, W: W };
}
function _trendCmp(a, b, A) {
  A = A || { s: {}, det: {} };
  var d = ((A.s && A.s[b]) || 0) - ((A.s && A.s[a]) || 0);
  if (d) return d;
  var db = (A.det && A.det[b]) || {}, da = (A.det && A.det[a]) || {};
  d = (db.streak || 0) - (da.streak || 0);
  return d || (a - b);
}
/* ==== 以上为原样拷贝 ==== */

const PLAYS = [
  { k: 2, nm: "选二", pay: { 2: 19 } },
  { k: 3, nm: "选三", pay: { 3: 52, 2: 3 } },
  { k: 4, nm: "选四", pay: { 4: 93, 3: 5, 2: 3 } },
  { k: 5, nm: "选五", pay: { 5: 1000, 4: 20, 3: 3 } }
];
const P2 = x => String(x).padStart(2, "0");

function rank(data, off) {
  const T = _trendCalc(data, off);
  const o = [];
  for (let i = 1; i <= 80; i++) o.push(i);
  o.sort((a, b) => _trendCmp(a, b, T));
  return { T, o };
}
function grp(R, k, gi) {
  const g = R.o.slice(gi * k, gi * k + k);
  g.sort((a, b) => a - b);
  return g;
}
function hit(g, dw) {
  const d = new Set(dw);
  return g.filter(n => d.has(n)).length;
}

function report(label, data) {
  const R0 = rank(data, 0), R1 = rank(data, 1);
  const dw0 = getNums(data[0]);
  console.log("\n=== " + label + " ===");
  console.log("最新期(data[0]) = " + data[0].p + " " + data[0].d + "  " + dw0.join(" "));
  console.log("榜单前 12 名（形状数/连出）：");
  const top = R0.o.slice(0, 12).map(n => P2(n) + "(" + (R0.T.s[n] || 0) + "/" + ((R0.T.det[n] || {}).streak || 0) + ")");
  console.log("  " + top.join("  "));
  let backTotal = 0, hitN = 0;
  for (const P of PLAYS) {
    const lines = [];
    for (let gi = 0; gi < 2; gi++) {
      const g = grp(R0, P.k, gi);
      const h = hit(grp(R1, P.k, gi), dw0);
      const amt = P.pay[h] || 0;
      if (amt > 0) { backTotal += amt; hitN++; }
      lines.push("第" + (gi + 1) + "组 " + g.map(P2).join(" ") + "   上期 " + h + "/" + P.k + (amt ? " +" + amt : " –"));
    }
    console.log(P.nm + "\t" + lines[0]);
    console.log("\t" + lines[1]);
  }
  console.log("上期结算: 中奖 " + hitN + " 注 · 奖金 +" + backTotal + " 元（成本 16 元）");
}

const raw = JSON.parse(fs.readFileSync(__dirname + "/../data/kl8_500.json", "utf8"));
const extra = process.argv.slice(2);   // 例如 2026318 / 2026318,2026319

report("本地数据（最新 " + raw[0].p + "）", raw);

if (extra.length) {
  const known = {
    "2026318": { p: "2026318", d: "2026-11-28", n: [3, 9, 10, 14, 19, 20, 23, 30, 35, 40, 43, 44, 49, 53, 55, 56, 69, 73, 77, 80] },
    "2026319": { p: "2026319", d: "2026-11-29", n: [6, 7, 13, 14, 15, 17, 21, 26, 30, 32, 42, 44, 45, 59, 62, 66, 70, 77, 78, 79] }
  };
  const add = extra.join(",").split(",").map(p => {
    if (!known[p]) { console.error("未知期号 " + p); process.exit(1); }
    return known[p];
  });
  const d2 = add.concat(raw).sort((a, b) => String(b.p).localeCompare(String(a.p)));
  report("补入 " + add.map(x => x.p).join("+") + " 后", d2);
}
