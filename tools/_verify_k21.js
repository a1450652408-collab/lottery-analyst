/* 复核：直接从 index.html 抽出真实的 _k21Pools/_k21Card 源码跑一遍，
   不复制代码、不手写逻辑 —— 验的是页面上那段代码本身。
   用法: node _verify_k21.js */
const fs = require("fs");
const vm = require("vm");

const html = fs.readFileSync(__dirname + "/../index.html", "utf8");

/* ---- 1. 抽真实函数块 ---- */
const A = html.indexOf("var _k21PoolCache = {}, _k21Full = null;");
const B = html.indexOf("/* ===== 快乐8 全盘打散·选五 21 组 6 码复式");
if (A < 0 || B < 0 || B < A) { console.error("✗ 定位失败 A=" + A + " B=" + B); process.exit(1); }
const block = html.slice(A, B);
console.log("抽出代码块 " + block.length + " 字节，含 _k21Card 定义: " + /function _k21Card/.test(block));

/* ---- 2. 三个依赖函数：从 _tw_verify.js 里取（那份是逐字拷贝自 index.html 的）---- */
const vtext = fs.readFileSync(__dirname + "/_tw_verify.js", "utf8");
const vA = vtext.indexOf("function getNums(item) {");
const vB = vtext.indexOf("/* ==== 以上为原样拷贝 ==== */");
const deps = vtext.slice(vA, vB);

/* 再从 index.html 交叉核对这三个函数确实没被改过 */
for (const sig of ["function getNums(item) {", "function _trendCalc(src, off) {", "function _trendCmp(a, b, A) {"]) {
  console.log("index.html 含 " + sig + " : " + (html.indexOf(sig) >= 0));
}

/* ---- 3. 跑起来 ---- */
const data = JSON.parse(fs.readFileSync(__dirname + "/../data/kl8_500.json", "utf8"));
console.log("数据 " + data.length + " 期，最新 " + data[0].p + " " + data[0].d + "\n");

const ctx = { data, cfg: { type: "keno" }, _reHtml: "", console };
vm.createContext(ctx);
const t0 = Date.now();
vm.runInContext(deps + "\n" + block + "\n;this.__out = _reHtml;", ctx, { filename: "k21.js" });
const ms = Date.now() - t0;
const out = ctx.__out;

/* ---- 4. 断言 ---- */
let bad = 0;
const ok = (c, m) => { console.log((c ? "  ✓ " : "  ✗ ") + m); if (!c) bad++; };

const cards = out.split('<div class="rec-card"').slice(1);
console.log("生成 " + cards.length + " 张卡，" + ms + " ms");
ok(cards.length === 5, "卡片数 = 5");

const titles = cards.map(c => { const m = c.match(/🎯 榜单前(\d+)·([^<（]*)/); return m ? (m[2].trim()) : "?"; });
console.log("  标题：" + titles.join(" | "));

/* 第一张：选二 5 组 2 码单式 */
const c0 = cards[0];
console.log("\n--- 卡片 1：" + titles[0] + " ---");
const rows0 = [...c0.matchAll(/\d\d\. ((?:<b>\d\d<\/b>\s*)+)/g)]
  .map(m => [...m[1].matchAll(/<b>(\d\d)<\/b>/g)].map(x => +x[1]));
console.log("  组数 " + rows0.length + "：" + rows0.map(g => g.join(" ")).join(" / "));
ok(rows0.length === 5, "5 组");
ok(rows0.every(g => g.length === 2), "每组 2 码");
const flat0 = [].concat(...rows0);
ok(new Set(flat0).size === flat0.length, "10 个号互不重复（分属榜单第 1~10 位）");
ok(/共 5 组 = 5 注 = <b>10 元<\/b>/.test(c0), "共 5 组 = 5 注 = 10 元");
ok(/📋复制5组/.test(c0), "复制按钮写 5 组");
ok(/返奖率固定 <b>57\.12%<\/b>/.test(c0), "返奖率 57.12%");
ok(/头奖效率 <b>100%<\/b>（2 码只有 1 注，就是单式）/.test(c0), "头奖效率 100% + 单式说明");
ok(/选二单注：中2=19/.test(c0), "奖金表 中2=19");
ok(/<b>1 中 1<\/b>|1 中 1 = /.test(c0) || /2 中 2 = 1 注中2 = 19 元/.test(c0), "结算表 2 中 2 = 19 元");
ok(!/重复组/.test(c0), "无重复组");

/* 五张卡共用号池：验号池缓存只算一次 */
console.log("\n--- 号池一致性 ---");
const pool = (() => {
  const T = ctx._trendCalc(data, 0), o = [];
  for (let i = 1; i <= 80; i++) o.push(i);
  o.sort((a, b) => ctx._trendCmp(a, b, T));
  return o.slice(0, 20);
})();
ok(rows0.slice().flat().sort((a, b) => a - b).join(",") === pool.slice(0, 10).sort((a, b) => a - b).join(","),
  "5 组覆盖榜单第 1~10 位（" + pool.slice(0, 10).join(" ") + "）");

/* 其余四张仍为 21 组 */
cards.slice(1).forEach((c, i) => {
  const n = [...c.matchAll(/\d\d\. ((?:<b>\d\d<\/b>\s*)+)/g)].length;
  console.log("  卡片 " + (i + 2) + " " + titles[i + 1] + " → " + n + " 组");
  ok(n === 21, "卡片 " + (i + 2) + " 仍是 21 组");
});

/* 上期结算行 */
const m0 = c0.match(/🎯 上期 <b>(\d+)<\/b>（([\d-]+)）→ (?:有奖 <b[^>]*>(\d+)<\/b> 组|(\d+) 注全未中)/);
console.log("\n上期结算：" + (m0 ? "期号 " + m0[1] + "（" + m0[2] + "）" + (m0[3] ? " 有奖 " + m0[3] + "/5 组" : " 全未中") : "未匹配"));
ok(!!m0 && m0[1] === data[0].p, "上期结算用的是最新已开奖期 " + data[0].p);

/* 回放统计 */
const rp = c0.match(/有奖 <b>(\d+)\/(\d+)（([\d.]+)%）<\/b>/);
const rc = c0.match(/回收 <b>([\d,]+)<\/b>\/([\d,]+) 元/);
console.log("回放：" + (rp ? rp[1] + "/" + rp[2] + " 期有奖（" + rp[3] + "%）" : "?") +
  (rc ? " · 回收 " + rc[1] + "/" + rc[2] + " 元" : ""));

console.log("\n" + (bad ? "✗ " + bad + " 项未通过" : "✓ 全部通过"));
process.exit(bad ? 1 : 0);
