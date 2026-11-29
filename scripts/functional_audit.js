/* 功能审计: 用桩 DOM 加载 index.html 的应用脚本, 对 10 个彩种跑 generateRecommend + renderAnalysis
 * 目的: 捕捉运行时异常(如历史上的 双色球 getBlues 崩溃) */
const fs = require("fs"), path = require("path"), vm = require("vm");
const ROOT = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");

/* ---- 找到含 window._C 的 script 块并注入导出 ---- */
const blocks = [...html.matchAll(/<script(?![^>]*src=)[^>]*>([\s\S]*?)<\/script>/g)].map(m => m[1]);
const idx = blocks.findIndex(b => b.includes("window._C = {"));
if (idx < 0) { console.log("未找到应用脚本块"); process.exit(1); }
let app = blocks[idx];
const tail = app.lastIndexOf("})();");
if (tail < 0) { console.log("未找到 IIFE 结尾"); process.exit(1); }
const EXPORT = `;window.__T = { generateRecommend: generateRecommend, renderAnalysis: renderAnalysis, renderRecommend: renderRecommend, _C: window._C, setCur: function(v){ cur = v; }, getCur: function(){ return cur; }, trendCalc: _trendCalc };\n`;
app = app.slice(0, tail) + EXPORT + app.slice(tail);
console.log("应用脚本块 #" + (idx + 1) + " (" + blocks[idx].length + " 字符) 已注入导出");

/* ---- 桩 DOM ---- */
const ctxStub = new Proxy({}, { get: (t, k) => (k === "canvas" ? { width: 300, height: 150 } : (k === "measureText" ? (() => ({ width: 10 })) : (() => {}))) });
let PARENT = null;
function getParent() {
  if (!PARENT) PARENT = {
    style: {}, classList: { add() {}, remove() {}, contains() { return false; } }, innerHTML: "", children: [],
    clientWidth: 360, clientHeight: 220, offsetWidth: 360, offsetHeight: 220,
    appendChild() {}, addEventListener() {}, querySelector() { return fakeEl(); }, querySelectorAll() { return []; },
    getAttribute() { return null; }, setAttribute() {}, getBoundingClientRect() { return { width: 360, height: 220, top: 0, left: 0 }; }
  };
  return PARENT;
}
function fakeEl() {
  const el = {
    style: {}, classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    innerHTML: "", textContent: "", value: "0", checked: false, dataset: {}, children: [],
    appendChild() {}, removeChild() {}, insertBefore() {}, addEventListener() {}, removeEventListener() {},
    querySelector() { return fakeEl(); }, querySelectorAll() { return []; },
    getAttribute() { return null; }, setAttribute() {}, removeAttribute() {}, hasAttribute() { return false; },
    getContext() { return ctxStub; }, getBoundingClientRect() { return { width: 360, height: 220, top: 0, left: 0 }; },
    focus() {}, click() {}, closest() { return null; }, cloneNode() { return fakeEl(); }, remove() {},
    parentNode: null, nextSibling: null, offsetWidth: 360, offsetHeight: 220, clientWidth: 360, clientHeight: 220,
    scrollTop: 0, scrollHeight: 300, getElementsByTagName() { return []; }, insertAdjacentHTML() {}, contains() { return false; }
  };
  el.parentNode = getParent();
  return el;
}
const elCache = {};
const document = {
  getElementById(id) { if (!elCache[id]) elCache[id] = fakeEl(); return elCache[id]; },
  querySelector() { return fakeEl(); }, querySelectorAll() { return []; },
  createElement() { return fakeEl(); }, createTextNode() { return {}; },
  addEventListener() {}, removeEventListener() {}, body: fakeEl(), head: fakeEl(), documentElement: fakeEl(),
  cookie: "", readyState: "complete", title: "", hidden: false,
  getElementsByClassName() { return []; }, getElementsByTagName() { return []; }
};
const sandbox = {
  console, setTimeout, clearTimeout, setInterval, clearInterval,
  document, localStorage: { getItem(k) { return (process.env.COVER === "1" && String(k).indexOf("kl8_cover") === 0) ? "1" : null; }, setItem() {}, removeItem() {} },
  navigator: { userAgent: "node", clipboard: { writeText() {} } }, location: { href: "http://x/", search: "", hash: "" },
  requestAnimationFrame(cb) { return 1; }, cancelAnimationFrame() {},
  getComputedStyle() { return { getPropertyValue() { return ""; } }; },
  IntersectionObserver: class { observe() {} unobserve() {} disconnect() {} },
  ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
  fetch: (url) => {
    const u = String(url).split("?")[0];
    try {
      const p = path.join(ROOT, u);
      if (fs.existsSync(p)) return Promise.resolve({ ok: true, json: () => Promise.resolve(JSON.parse(fs.readFileSync(p, "utf8"))) });
    } catch (e) {}
    return Promise.resolve({ ok: true, json: () => Promise.resolve([]) });
  },
  alert() {}, encodeURIComponent, decodeURIComponent, Math, Date, JSON, Object, Array, String, Number, Boolean, isNaN, parseInt, parseFloat, Set, Map, RegExp, Error, Promise
};
sandbox.window = sandbox; sandbox.globalThis = sandbox; sandbox.self = sandbox;
vm.createContext(sandbox);

/* ---- 1) 按 DOM 顺序加载全部 script 块 (应用块用注入版本) ---- */
blocks.forEach((b, i) => {
  const src = (i === idx) ? app : b;
  const tag = (i === idx) ? "app-block(注入)" : (b.includes("__LOTTERY_DATA") ? "data-block" : "block#" + (i + 1));
  try { vm.runInContext(src, sandbox, { filename: tag }); console.log("加载 " + tag + " ✓ (" + b.length + " 字符)"); }
  catch (e) { console.log("加载 " + tag + " 失败: " + e.message + "\n  " + (e.stack || "").split("\n")[1]); }
});
console.log("window.__T 可用: " + !!(sandbox.window.__T));

const T = sandbox.window.__T;
if (!T) { console.log("导出失败, 终止"); process.exit(1); }
const EMD = sandbox.window.__LOTTERY_DATA;

/* ---- 2) 逐彩种跑 generateRecommend + renderAnalysis ---- */
console.log("\n======== 逐彩种功能测试 ========");
const types = ["ssq", "dlt", "qlc", "kl8", "fc3d", "pl3", "pl5", "qxc", "ttcx4", "sh15x5"];
let fail = 0;
types.forEach(t => {
  const cfg = T._C[t], data = (EMD[t] || []).map(x => ({
    p: x.p, d: x.d,
    n: x.n ? x.n.slice() : (x.r ? (Array.isArray(x.r) ? x.r.slice() : [x.r]) : undefined),
    r: x.r ? (Array.isArray(x.r) ? x.r.slice() : [x.r]) : x.r,
    b: x.b
  }));
  if (!data.length) { console.log("  ✗ " + t + ": 无数据"); fail++; return; }
  const use = data.slice(0, Math.min(cfg.recPeriod || 30, data.length));
  let recErr = null, rec = null;
  try { rec = T.generateRecommend(use, cfg); } catch (e) { recErr = e; }
  let rndErr = null;
  try { T.setCur(t); T.renderAnalysis(t, data); } catch (e) { rndErr = e; }
  const okRec = !recErr, okRnd = !rndErr;
  if (!okRec || !okRnd) fail++;
  const summary = okRec ? Object.keys(rec || {}).length + " 字段" : "-";
  console.log(`  ${okRec && okRnd ? "✓" : "✗"} ${t.padEnd(7)} generateRecommend:${okRec ? "OK" : "异常"}(${summary}) renderAnalysis:${okRnd ? "OK" : "异常"}`);
  if (recErr) console.log("      recErr: " + recErr.message + "\n      " + (recErr.stack || "").split("\n")[1]);
  if (rndErr) console.log("      rndErr: " + rndErr.message + "\n      " + (rndErr.stack || "").split("\n")[1]);
});

/* ---- 3) kl8 卡片渲染覆盖检查 (异步: 让 fetch 回调跑完) ---- */
(async function () {
  const SHIFT = parseInt(process.env.SHIFT || "0", 10);   // 拨回 N 期，用于验证"上期有中奖"分支
  const emd = (EMD.kl8 || []).slice(SHIFT).map(x => ({ p: x.p, d: x.d, n: x.n.slice() }));
  T.setCur("kl8");
  T.renderAnalysis("kl8", emd);
  T.renderRecommend("kl8", emd);
  await new Promise(r => setTimeout(r, 200));   // 等 fetch(...).then 回调
  const recHtml = elCache["enhancedRecs"] ? elCache["enhancedRecs"].innerHTML : "";
  console.log("\n======== kl8 卡片渲染检查 (enhancedRecs " + recHtml.length + " 字符) ========");
  const required = ["全盘打散", "选八9码复式", "选九10码复式", "选十11码复式", "选五9码复式", "信号策略", "热度TOP10", "选三·每月追号", "选六·每月追号", "选二·每月追号", "选四·每区一个", "选八·50注", "选二~选五"];
  required.forEach(r => console.log("  " + (recHtml.includes(r) ? "✓" : "✗") + " 含卡片: " + r));
  const coverN = (recHtml.match(/覆盖模式/g) || []).length;
  console.log("  覆盖模式开关 " + coverN + " 个 (期望3 = 选二/选三/选六 · 选四卡已移除) (COVER=" + (process.env.COVER || "0") + ")");
  if (!process.env.COVER && coverN !== 3) { console.log("  ✗ 选四卡的覆盖模式应已移除"); fail++; }
  console.log("  覆盖模式明细表: " + (recHtml.includes("本月明细 · ") ? "已渲染" : "未渲染"));
  if (process.env.DUMP) { require("fs").writeFileSync(process.env.DUMP, recHtml); console.log("  已导出渲染结果 → " + process.env.DUMP); }
  const dkRows = (recHtml.match(/\d\d\. /g) || []).length;
  const dkGrp = recHtml.match(/\d\d\. (?:<b>\d\d<\/b> ){5}<b>\d\d<\/b>/g) || [];
  const b6 = dkGrp.length * 6;
  console.log("  卡片1(21组6码) → 组行数 " + dkRows + " (期望21)  完整组行 " + dkGrp.length + " (期望21)  号码槽 " + b6 + " (期望126)  文案126注252元 = " + (recHtml.includes("126 注 =") ? "有" : "缺"));

  /* 全盘打散的号位顺序必须来自读图形状数 —— 用同一份数据重算一遍，逐组比对 */
  if (T.trendCalc && dkGrp.length === 21) {
    const _T = T.trendCalc(emd, 0) || {}, _sc = _T.s || {}, _dt = _T.det || {};
    const _od = [];
    for (let i = 1; i <= 80; i++) _od.push(i);
    /* 三把尺：形状数 → 连出长度 → 小号 */
    _od.sort((a, b) => ((_sc[b] || 0) - (_sc[a] || 0))
      || (((_dt[b] || {}).streak || 0) - ((_dt[a] || {}).streak || 0))
      || (a - b));
    /* 2026-11-29：号池从全 80 收成前 20，组内步长 17，第 21 组用 13 避开重复 */
    const _pool = _od.slice(0, 20);
    const _exp = [];
    for (let k = 0; k < 21; k++) {
      const g = [], st = (k === 20) ? 13 : 17;
      for (let j = 0; j < 6; j++) g.push(_pool[(k + j * st) % 20]);
      g.sort((a, b) => a - b);
      _exp.push(g.map(n => String(n).padStart(2, "0")).join(" "));
    }
    const _act = dkGrp.map(s => (s.match(/\d\d/g) || []).slice(1).join(" "));
    const _hit = _exp.filter((e, i) => e === _act[i]).length;
    const _dkUniq = new Set(_act).size;
    console.log("  全盘打散排序源 → 与读图形状数重算一致 " + _hit + "/21 " + (_hit === 21 ? "✓（已跟走势图对齐）" : "✗（还不是按形状排序）")
      + "  组1 " + _act[0] + " / 期望 " + _exp[0]);
    console.log("  全盘打散号池 → 去重后 " + _dkUniq + " 组 (期望21，前20池靠步长13错开) "
      + (_dkUniq === 21 ? "✓" : "✗"));
    if (_hit !== 21) { console.log("  ✗ 全盘打散号位顺序不是形状数排序"); fail++; }
    if (_dkUniq !== 21) { console.log("  ✗ 全盘打散出现重复组"); fail++; }
  } else if (!T.trendCalc) {
    console.log("  ✗ 未能导出 trendCalc，无法校验全盘打散排序源"); fail++;
  }

  // 选四卡：走势/最热/最温 三档切换 + 49 个月前端实测
  const x4Head = /🎯 选四·每区一个[^<]*/.exec(recHtml);
  const x4Pills = ["走势", "最热", "最温"].every(s => recHtml.includes(s)) && recHtml.includes("window._x4Switch");
  const x4Bt = /📊 (\d+) 个月实测/.exec(recHtml);
  const x4Ruler = recHtml.includes("口径：近");
  const x4DefOk = recHtml.includes("形状数（重号·邻号·连号延长·斜连·连出）");
  /* 回测命中数字随引擎走，读出来判个合理区间，不再写死 */
  const x4WarnM = /top20 平均命中 ([\d.]+) 个/.exec(recHtml);
  const x4WarnOk = !!x4WarnM && Math.abs(+x4WarnM[1] - 5.0) < 0.15;
  console.log("  选四卡 → 标题 " + (x4Head ? "有" : "缺")
    + "  三档(走势/最热/最温) " + (x4Pills ? "有" : "缺")
    + "  回测月数 " + (x4Bt ? x4Bt[1] : 0) + " (期望49)"
    + "  默认档=走势 " + (x4DefOk ? "是" : "否")
    + "  口径文案 " + (x4Ruler ? "有" : "缺")
    + "  走势警示 " + (x4WarnOk ? "有（top20 平均命中 " + x4WarnM[1] + " 个）" : "缺"));
  if (!x4Head || !x4Pills || !x4Bt || Number(x4Bt[1]) < 40 || !x4Ruler || !x4DefOk || !x4WarnOk) {
    console.log("  ✗ 选四卡结构异常"); fail++;
  }

  // 三档逐个切换：号码要换、回测数字要跟着换、说明文案要对得上
  const x4ModeList = [["trend", "走势", "没有权重、没有遗漏、没有区间热度"],
                      ["hot",   "最热", "热号的优势只在短窗口里冒头"],
                      ["warm",  "最温", "温号 = 出现次数最贴近理论值"]];
  const x4Snap = {};
  for (const [mk, ml, tag] of x4ModeList) {
    try {
      sandbox.window._x4Switch(mk);
      const h = (elCache["x4Body"] && elCache["x4Body"].innerHTML) || "";
      const m4 = /中4 <b>(\d+)<\/b> 次/.exec(h);
      const mn = /月均回款 <b>([\d.]+) 元/.exec(h);
      const mb = (h.match(/<span class="ball r">\d\d<\/span>/g) || []).map(s => s.slice(-9, -7));
      const hasTag = h.includes(tag);
      const curOn = new RegExp('background:#00838f;color:#fff;font-weight:700[^>]*>' + ml).test(h);
      x4Snap[mk] = mb.join(" ");
      console.log("  选四卡·" + ml + " → 号码 " + (mb.join(" ") || "?")
        + "  中4 " + (m4 ? m4[1] : "?") + " 次  月均回款 " + (mn ? mn[1] : "?") + " 元"
        + "  说明 " + (hasTag ? "有" : "缺")
        + "  高亮 " + (curOn ? "对" : "错")
        + "  切换 " + (m4 && mn && hasTag && mb.length === 4 ? "生效" : "失败"));
      if (!m4 || !mn || !hasTag || mb.length !== 4) { console.log("  ✗ " + ml + "档切换异常"); fail++; }
    } catch (e) {
      console.log("  选四卡·" + ml + " 异常: " + e.message); fail++;
    }
  }
  // 三档号码必须互不相同 —— 证明选号逻辑真的分叉了，不是换个标签
  const x4Distinct = new Set(Object.values(x4Snap)).size;
  console.log("  选四三档号码互异 " + x4Distinct + "/3 " + (x4Distinct === 3 ? "✓" : "✗"));
  if (x4Distinct !== 3) fail++;
  sandbox.window._x4Switch("trend");   // 恢复首屏默认档
  // 选八·50注卡：50 注、每注 8 个号、互不重复、号池=榜单前20、每号 19~21 次、实测数字在
  const x10Head = /🎯 选八·50注[^<]*/.exec(recHtml);
  const x10CopyFn = typeof sandbox.window._x10Copy === "function";
  const x10R60 = /近(\d+)期实测: 回款 <b>([\d,]+)<\/b> \/ 成本 ([\d,]+)/.exec(recHtml);
  const x10Area = (recHtml.split("🎯 选八·50注")[1] || "").split("📋复制全部50注")[0];
  const x10Lits = x10Area.match(/>\d\d(?: \d\d){7}</g) || [];
  const x10Set = new Set(x10Lits.map(s => s.slice(1, -1)));
  const x10Cover = new Set();
  const x10Freq = {};
  x10Set.forEach(s => s.split(" ").forEach(n => { x10Cover.add(n); x10Freq[n] = (x10Freq[n] || 0) + 1; }));
  const x10Fv = Object.values(x10Freq);
  const x10Fmin = x10Fv.length ? Math.min(...x10Fv) : 0;
  const x10Fmax = x10Fv.length ? Math.max(...x10Fv) : 0;
  /* 2026-11-29：号池改成榜单前 20 —— 覆盖的 20 个号必须正是那 20 个 */
  let x10InPool = false;
  if (T.trendCalc) {
    const _T3 = T.trendCalc(emd, 0) || {}, _s3 = _T3.s || {}, _d3 = _T3.det || {};
    const _o3 = [];
    for (let i = 1; i <= 80; i++) _o3.push(i);
    _o3.sort((a, b) => ((_s3[b] || 0) - (_s3[a] || 0))
      || (((_d3[b] || {}).streak || 0) - ((_d3[a] || {}).streak || 0)) || (a - b));
    const _p20 = new Set(_o3.slice(0, 20).map(n => String(n).padStart(2, "0")));
    x10InPool = x10Cover.size > 0 && [...x10Cover].every(n => _p20.has(n));
  }
  console.log("  选八50注卡 → 标题 " + (x10Head ? "有" : "缺")
    + "  注数 " + x10Set.size + " (期望50)"
    + "  覆盖 " + x10Cover.size + "/20"
    + "  每号 " + x10Fmin + "~" + x10Fmax + " 次 (期望19~21)"
    + "  号池=榜单前20 " + (x10InPool ? "✓" : "✗")
    + "  复制函数 " + (x10CopyFn ? "有" : "缺")
    + "  实测近 " + (x10R60 ? x10R60[1] : "?") + " 期回款 " + (x10R60 ? x10R60[2] : "?") + " / 成本 " + (x10R60 ? x10R60[3] : "?"));
  if (!x10Head || x10Set.size !== 50 || x10Cover.size !== 20 || x10Fmin < 19 || x10Fmax > 21 || !x10InPool || !x10CopyFn) {
    console.log("  ✗ 选八50注卡结构异常"); fail++;
  }
  // 走势图卡：30期 × 80号，红球 = 当期开出，底部四行统计
  const tr = elCache["trendRecs"] ? elCache["trendRecs"].innerHTML : "";
  if (process.env.DUMPTR) { require("fs").writeFileSync(process.env.DUMPTR, tr); console.log("  已导出走势图卡 → " + process.env.DUMPTR); }
  const trRows = (tr.match(/<tr>/g) || []).length;
  const trHits = (tr.match(/class="hit"/g) || []).length;
  const trTh = (tr.match(/<th>/g) || []).length;
  const trStat = (tr.match(/<td class="st">/g) || []).length;
  const trPer = (tr.match(/<td class="lk">(\d{5})<\/td>/g) || []).length;
  const trTs = (tr.match(/<td class="ts/g) || []).length;
  const trTp = (tr.match(/class="ts tp"/g) || []).length;
  const trRead = tr.includes("kl8tr-read") && tr.includes("图上挑出的 20 码");
  /* 20 码固定 20 个：标签数字、蓝底格数、逐个号的形状标注，三方对齐 */
  const tpN = /图上挑出的 20 码<\/b>（(\d+) 个/.exec(tr);
  const tpTags = (tr.match(/font-size:9px;margin-left:1px">([^<]*)<\/i>/g) || [])
    .map(s => (/margin-left:1px">([^<]*)<\/i>/.exec(s) || [])[1] || "");
  const tpSum = (tr.match(/20 码里踩中：重号 <b>(\d+)<\/b> · 邻号 <b>(\d+)<\/b> · 连号延长 <b>(\d+)<\/b> · 斜连 <b>(\d+)<\/b> · 连出 <b>(\d+)<\/b> 个/) || []);
  const tpTagOk = tpTags.length === 20 && tpTags.every(s => s.length >= 1 && /^[重邻延斜连]+$/.test(s));
  // A · 本期结构快照（和值/跨度/奇偶/重号/连号对）
  const trStruct = /📐 <b>本期结构<\/b>（\d+ 期/.test(tr);
  const trStructVals = /和值 <b>(\d+)<\/b>（810±90）· 跨度 <b>(\d+)<\/b>（73）· 奇偶 <b>(\d+:\d+)<\/b>（10:10）· 重号 <b>(\d+)<\/b> 个（5）· 连号对 <b>(\d+)<\/b>（4\.8）/.exec(tr);
  console.log("  走势图卡 → 表体 " + (tr.includes("kl8tr-wrap") ? "有" : "缺")
    + "  号码列 " + trTh + "/80"
    + "  tr " + trRows + " (期望36)"
    + "  红球 " + trHits + " (期望600)"
    + "  统计格 " + trStat + " (期望320)"
    + "  形状数格 " + trTs + " (期望80) 蓝底 " + trTp + " (期望20=挑出的码数)"
    + "  形状标注 " + tpTags.length + "/20" + (tpTagOk ? "" : " ✗")
    + "  五形计数 " + (tpSum ? tpSum.slice(1).join("/") : "缺")
    + "  期号行 " + trPer + " (期望30)"
    + "  解读 " + (trRead ? "有" : "缺")
    + "  本期结构 " + (trStructVals ? "和" + trStructVals[1] + " 跨" + trStructVals[2] + " 奇偶" + trStructVals[3] + " 重" + trStructVals[4] + " 连" + trStructVals[5] : "缺"));
  if (!tr.includes("kl8tr-wrap") || trTh !== 80 || trRows !== 36 || trHits !== 600
    || trStat !== 320 || trPer !== 30 || trTs !== 80 || !tpN || +tpN[1] !== 20 || trTp !== 20
    || !trRead || !tpTagOk || !tpSum
    || !trStruct || !trStructVals) {
    console.log("  ✗ 走势图卡结构异常"); fail++;
  }
  // 结构快照的数值要跟当期开奖对得上（和值 = 20 个号相加）
  if (trStructVals) {
    const lastDraw = (EMD.kl8[SHIFT] || {}).n || [];
    const sumOk = +trStructVals[1] === lastDraw.reduce((a, b) => a + b, 0);
    const oddOk = +trStructVals[3].split(":")[0] === lastDraw.filter(x => x % 2).length;
    console.log("  结构快照核对 → 和值 " + (sumOk ? "对" : "错(" + lastDraw.reduce((a, b) => a + b, 0) + ")")
      + "  奇数个数 " + (oddOk ? "对" : "错") + "  样本 " + (lastDraw.length) + " 个号");
    if (!sumOk || !oddOk) { console.log("  ✗ 结构快照数值不符"); fail++; }
  }
  const trZero = (tr.match(/<td class="ts[^"]*">0<\/td>/g) || []).length;
  const trVals = (tr.match(/<td class="ts[^"]*">(\d+)<\/td>/g) || []).map(x => +x.replace(/[^\d]/g, ""));
  const trMax = trVals.length ? Math.max(...trVals) : 0;
  console.log("  走势引擎 → 形状数格 " + trVals.length + " 个 · 最高 " + trMax + " 种 · 0 种格 " + trZero
    + "  " + (trVals.length === 80 && trMax >= 3 && trMax <= 5 && trZero > 20 && trZero < 60 ? "正常" : "异常"));
  if (trVals.length !== 80 || trMax < 3 || trMax > 5 || trZero < 20 || trZero > 60) { console.log("  ✗ 走势引擎评分异常"); fail++; }
  /* 选二~选五 · 每档两组：28 个胶囊、同档两组不重号、号码必须等于同一张榜单的前 2k 名 */
  {
    const twI = recHtml.indexOf("🎯 选二~选五");
    const twJ = twI >= 0 ? recHtml.indexOf('<div class="rec-card"', twI) : -1;
    const twSeg = twI >= 0 ? recHtml.slice(twI, twJ > twI ? twJ : twI + 16000) : "";
    /* 2026-11-29 视觉统一：胶囊 → 号码球 + 形状点阵，分数 = 亮起来的点 */
    const twChips = [...twSeg.matchAll(/<span class="ball r">(\d\d)<\/span><div class="tw-dots">([\s\S]*?)<\/div>/g)]
      .map(m => [+m[1], (m[2].match(/class="on"/g) || []).length]);
    const twWant = [2, 2, 3, 3, 4, 4, 5, 5];
    const twGroups = [];
    let twAt = 0;
    for (const k of twWant) { twGroups.push(twChips.slice(twAt, twAt + k)); twAt += k; }
    // 同档两组不许重号（重了就等于只买一组）
    const twOv = [];
    for (let p2 = 0; p2 < 4; p2++) {
      const A = new Set(twGroups[p2 * 2].map(x => x[0]));
      twOv.push(twGroups[p2 * 2 + 1].map(x => x[0]).filter(n => A.has(n)).length);
    }
    // 用同一份数据重算榜单，逐组比对
    const _T2 = T.trendCalc(emd, 0) || {}, _s2 = _T2.s || {}, _d2 = _T2.det || {};
    const _o2 = []; for (let n = 1; n <= 80; n++) _o2.push(n);
    _o2.sort((a, b) => ((_s2[b] || 0) - (_s2[a] || 0)) || (((_d2[b] || {}).streak || 0) - ((_d2[a] || {}).streak || 0)) || (a - b));
    let twMatch = 0;
    const twScOk = twChips.every(([n, sc]) => (sc === (_s2[n] || 0)));
    for (let p2 = 0; p2 < 4; p2++) {
      const k2 = [2, 3, 4, 5][p2];
      for (let g2 = 0; g2 < 2; g2++) {
        const want = _o2.slice(g2 * k2, g2 * k2 + k2).sort((x, y) => x - y).join();
        const got = twGroups[p2 * 2 + g2].map(x => x[0]).sort((x, y) => x - y).join();
        if (want === got) twMatch++;
      }
    }
    const twOk = twChips.length === 28 && twOv.every(x => x === 0) && twMatch === 8 && twScOk;
    console.log("  选二~选五卡 → 号码球 " + twChips.length + "/28  同档重号 " + twOv.join("/")
      + "  与榜单一致 " + twMatch + "/8  形状数标注 " + (twScOk ? "对" : "错") + "  " + (twOk ? "✓" : "✗"));
    if (!twOk) { console.log("  ✗ 选二~选五卡异常"); fail++; }
  }
  const _i0 = recHtml.indexOf("🎯 上期 <b>");  const dkLastTxt = _i0 < 0 ? "" : recHtml.slice(_i0, _i0 + 420).split('<div style="font-size:9px')[0].replace(/<[^>]+>/g, "").trim();
  const dkTr = (recHtml.match(/<tr style="border-top:1px solid #f4eefb/g) || []).length;
  console.log("  卡片1上期命中 → " + (dkLastTxt ? "有 [" + dkLastTxt + "]" : "缺")
    + "  每期明细行 " + dkTr + " (期望100)");
  console.log("  单式覆盖 : 全盘打散出现 " + (recHtml.match(/全盘打散/g) || []).length + " 次");
  const j9Rows = (recHtml.match(/\d\d \d\d \d\d \d\d \d\d \d\d \d\d \d\d \d\d/g) || []).length;
  const preM = recHtml.match(/<pre[^>]*>([\s\S]*?)<\/pre>/);
  const preLines = preM ? preM[1].split("\n").filter(s => s.trim()) : [];
  let bad = 0, seen = new Set();
  preLines.forEach(l => {
    const ns = l.trim().split(/\s+/).map(Number);
    if (ns.length !== 9 || ns.some(x => !(x >= 1 && x <= 80)) || new Set(ns).size !== 9) bad++;
    seen.add(ns.slice().sort((a, b) => a - b).join(","));
  });
  console.log("  信号卡(选九) → " + (recHtml.includes("本次不出手")
    ? "今日信号弱·走等待分支(不渲染号码)"
    : ("pre注行 " + preLines.length + " (期望1144)  去重后 " + seen.size + "  非法行 " + bad
       + "  含3.42% = " + (recHtml.includes("3.42%") ? "有" : "缺")))
    + "  文案0.0829% = " + (recHtml.includes("0.0829%") ? "有" : "缺")
    + "  旧四区13码残留 = " + ((recHtml.match(/四区各13码|每区单中10/g) || []).length ? "有(应删)" : "无"));

  // 2026-11-29 按用户要求删除的卡片：不应再出现在渲染结果里
  const goneList = ["13 倍预算线", "选五·断区缩水", "断区排除", "选一精准推荐",
                    "杀号精简", "EMA评分推荐", "区间均衡·EMA评分", "多因子投票",
                    "选十·精英轮换30组"];   // 2026-11-29：21<30 门槛永不成立，删卡
  const goneHit = goneList.filter(s => recHtml.includes(s));
  console.log("  已删卡片复检 → " + (goneHit.length ? "✗ 仍残留 " + goneHit.join(" / ") : "全部消失（988 / 断区缩水 / 断区排除 / 选一 / 杀号 / EMA / 区间均衡EMA / 多因子 / 精英轮换30组）"));
  if (goneHit.length) fail++;

  // 快乐8 不再渲染基本推荐；胆拖整块已于 2026-11-29 从 HTML 里删掉（双色球/大乐透也不要了）
  const bHtml = (elCache["basicRecs"] && elCache["basicRecs"].innerHTML) || "";
  const dHtml = (elCache["dantuoRecs"] && elCache["dantuoRecs"].innerHTML) || "";
  const bSec = elCache["basicSection"], dSec = elCache["dantuoSection"];
  const bHidden = !!(bSec && bSec.style && bSec.style.display === "none");
  const dGone = !dSec && !dHtml;   // 容器不存在 = 删干净了，比 display:none 更彻底
  console.log("  基本/胆拖 → 基本内容 " + (bHtml ? "有(应空)" : "空") + "  胆拖内容 " + (dHtml ? "有(应空)" : "空")
    + "  基本区块隐藏 " + (bHidden ? "是" : "否") + "  胆拖容器 " + (dGone ? "已删除" : "仍在"));
  if (bHtml || dHtml || !bHidden || !dGone) { console.log("  ✗ 基本/胆拖未彻底移除"); fail++; }

  // 全盘打散 / 选八50注：都应挂到读图形态
  console.log("  走势挂载 → 全盘打散 " + (recHtml.includes("每天按走势重排") ? "有" : "缺")
    + "  选八50注 " + (recHtml.includes("按\u003cb\u003e读图形态\u003c/b\u003e") ? "有" : "缺"));

  // KOPT 配置优化卡（异步 fetch，桩 DOM 下不会渲染，只做静态挂载检查）
  const koptOk = html.includes('id="koptCard"') && html.includes("function _koptMount")
    && html.includes("function _koptPaint") && html.includes("data/kopt_result.json");
  console.log("  KOPT卡 → " + (koptOk ? "已挂载(占位+_koptMount+_koptPaint+JSON路径)" : "缺失关键代码"));
  if (!koptOk) fail++;
  try {
    const kd = JSON.parse(fs.readFileSync(path.join(ROOT, "data/kopt_result.json"), "utf8"));
    const nb = (kd.L3_optimal || []).length;
    const hasBoth = (kd.L3_optimal || []).every(x => x.by_probability && x.by_jackpot_ev);
    console.log("  KOPT数据 → " + nb + " 档预算 · 双目标齐备 " + (hasBoth ? "是" : "否")
      + " · 门控 " + (kd.L1_detection && kd.L1_detection.gate_open ? "开" : "关"));
    if (!nb || !hasBoth) fail++;
  } catch (e) {
    console.log("  KOPT数据 → 读取失败: " + e.message);
    fail++;
  }

  /* ---- 4) 双色球 / 大乐透：走势口径检查（2026-11-29 新增） ----
     这一批卡片的号码全部来自同一张红球/蓝球榜单，所以能互相校验：
     走势卡画出来的榜单 === 基本推荐两注 === 大复试码池 === 精英30注的取号范围。 */
  console.log("\n======== 双色球/大乐透 走势口径 ========");
  for (const tk of ["ssq", "dlt"]) {
    const cL = T._C[tk];
    const dL = (EMD[tk] || []).map(x => ({ p: x.p, d: x.d, r: x.r.slice(), b: x.b }));
    T.setCur(tk);
    T.renderRecommend(tk, dL);
    await new Promise(r => setTimeout(r, 30));

    const th = (elCache["lottoTrendRecs"] && elCache["lottoTrendRecs"].innerHTML) || "";
    /* 2026-11-29 视觉重构：胶囊换成了「号码球 + 形状点阵」，分数 = 亮起来的小圆点个数 */
    const chips = [...th.matchAll(/<span class="ball (r|b)">(\d{2})<\/span><div class="lt-dots">([\s\S]*?)<\/div>/g)]
      .map(m => ({ n: +m[2], s: (m[3].match(/class="on"/g) || []).length, blue: m[1] === "b" }));
    /* 新版布局：红球只画两注要用的 2×rC 个，蓝球画 bC×2（两注）+2（备选）个 */
    const wantRed = cL.rC * 2, wantBlue = cL.bC * 2 + 2;
    const red = chips.filter(c => !c.blue).slice(0, wantRed);
    const blue = chips.filter(c => c.blue).slice(0, wantBlue);
    const okChip = red.length === wantRed && blue.length === wantBlue;
    console.log(`  ${tk} 走势卡 → 红球 ${red.length}/${wantRed} · 蓝球 ${blue.length}/${wantBlue} ` + (okChip ? "✓" : "✗"));
    if (!okChip) { fail++; continue; }

    let mono = red.every((c, i) => i === 0 || c.s <= red[i - 1].s);
    console.log(`    红球按形状数降序 ` + (mono ? "✓" : "✗") + `（${red.map(c => c.s).join("/")}）· 蓝球（${blue.map(c => c.s).join("/")}）`);
    if (!mono) fail++;

    const bh = (elCache["basicRecs"] && elCache["basicRecs"].innerHTML) || "";
    const bCards = bh.split('class="rec-card"').slice(1).map(c => ({
      r: [...c.matchAll(/<span class="ball r">(\d{2})<\/span>/g)].map(x => +x[1]),
      b: [...c.matchAll(/<span class="ball b">(\d{2})<\/span>/g)].map(x => +x[1])
    }));
    const eq = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
    const w1 = red.slice(0, cL.rC).map(c => c.n).sort((a, b) => a - b);
    const w2 = red.slice(cL.rC, cL.rC * 2).map(c => c.n).sort((a, b) => a - b);
    const ok1 = bCards[0] && eq(bCards[0].r, w1);
    const ok2 = bCards[1] && eq(bCards[1].r, w2);
    const noDup = bCards[0] && bCards[1] && bCards[0].r.every(n => bCards[1].r.indexOf(n) < 0);
    console.log(`    第1注=榜单前${cL.rC} ` + (ok1 ? "✓" : "✗") + ` [${w1.join(" ")}] · 第2注=接着${cL.rC}个 ` + (ok2 ? "✓" : "✗") + ` [${w2.join(" ")}] · 两注不重号 ` + (noDup ? "✓" : "✗"));
    if (!ok1 || !ok2 || !noDup) fail++;

    const eh = (elCache["enhancedRecs"] && elCache["enhancedRecs"].innerHTML) || "";
    const eCards = eh.split('class="rec-card"').slice(1);
    const findCard = kw => eCards.find(c => c.indexOf(kw) >= 0) || "";
    const bigCard = findCard("大复试");
    const bigRed = [...bigCard.matchAll(/<span class="ball r">(\d{2})<\/span>/g)].map(x => +x[1]);
    const wantBig = red.slice(0, cL.rC === 6 ? 9 : 8).map(c => c.n).sort((a, b) => a - b);
    const okBig = eq(bigRed, wantBig);
    console.log(`    大复试 ${bigRed.length}红 = 榜单前${wantBig.length} ` + (okBig ? "✓" : "✗") + ` [${bigRed.join(" ")}]`);
    if (!okBig) fail++;

    const elite = findCard("精英");
    const eRows = (elite.match(/class="rec-row"/g) || []).length;
    const eSets = [...elite.matchAll(/class="rec-row"[\s\S]*?(?=class="rec-row"|<\/div>\s*<div style="display:flex)/g)]
      .map(seg => [...seg[0].matchAll(/dt-ball[^>]*>(\d{2})</g)].map(x => +x[1]).slice(0, cL.rC));
    let maxOv = 0;
    for (let i = 0; i < eSets.length; i++) for (let j = i + 1; j < eSets.length; j++) {
      const ov = eSets[i].filter(n => eSets[j].indexOf(n) >= 0).length;
      if (ov > maxOv) maxOv = ov;
    }
    console.log(`    精英30注 → ${eRows} 行 · 任意两注最大重叠 ${maxOv}/${cL.rC} ` + (eRows === 30 && maxOv <= cL.rC - 1 ? "✓" : "✗"));
    if (eRows !== 30 || maxOv > cL.rC - 1) fail++;

    const trh = (elCache["trendRecs"] && elCache["trendRecs"].innerHTML) || "";
    const trSec = elCache["trendSection"];
    const trShown = !!(trSec && trSec.style && trSec.style.display === "block");
    /* 两张表（红球一张、蓝球一张）：表头格 = (1+rMax) + (1+bMax)；
       <td class="lk"> = 每张表 30 数据行 + tfoot 5 行标签，两张共 70 */
    const thN = (trh.match(/<th[ >]/g) || []).length;
    const bodyRows = (trh.match(/<td class="lk">/g) || []).length - 10;
    const bCell = (trh.match(/class="bhit"/g) || []).length;
    const tblN = (trh.match(/<table /g) || []).length;
    const wantCol = 2 + cL.rMax + cL.bMax;
    const okChart = trShown && thN === wantCol && bodyRows === 60 && bCell === 30 * cL.bC && tblN === 2 && trh.indexOf("形状数") >= 0;
    console.log(`    走势图 → ${trShown ? "显示" : "隐藏"} · ${tblN} 张表 · 表头 ${thN}/${wantCol} 列 · 数据行 ${bodyRows}/60 · 蓝球命中格 ${bCell}/${30 * cL.bC} · 形状数行 ` + (trh.indexOf("形状数") >= 0 ? "有" : "无") + (okChart ? " ✓" : " ✗"));
    if (!okChart) fail++;

    const dGone = !elCache["dantuoRecs"] && !/胆拖/.test(bh + eh);
    console.log(`    胆拖已删干净 ` + (dGone ? "✓" : "✗"));
    if (!dGone) fail++;
  }
  T.setCur("kl8");

  /* ---- 5) 全部彩种 renderRecommend 冒烟（2026-11-29：走势改造后 _LT 只对 lotto 有值，
     别的彩种走到同一段代码里要能安全跳过，这里就是抓这个的） ---- */
  console.log("\n======== 10 彩种 renderRecommend 冒烟 ========");
  for (const t of types) {
    const data = (EMD[t] || []).map(x => Object.assign({}, x));
    if (!data.length) continue;
    let err = null;
    try { T.setCur(t); T.renderRecommend(t, data); } catch (e) { err = e; }
    const sec = elCache["lottoTrendSection"];
    const hasTrend = !!(sec && sec.style && sec.style.display === "block");
    const wantTrend = t === "ssq" || t === "dlt";
    const ch = elCache["trendSection"];
    const hasChart = !!(ch && ch.style && ch.style.display === "block");
    const wantChart = wantTrend || t === "kl8";
    const ok = !err && hasTrend === wantTrend && hasChart === wantChart;
    console.log(`  ${ok ? "✓" : "✗"} ${t.padEnd(7)} renderRecommend:${err ? "异常 " + err.message : "OK"} · 走势榜单 ` + (hasTrend ? "显示" : "隐藏") + `（应${wantTrend ? "显示" : "隐藏"}）· 走势图 ` + (hasChart ? "显示" : "隐藏") + `（应${wantChart ? "显示" : "隐藏"}）`);
    if (!ok) fail++;
  }

  console.log("\n======== 汇总 ========");
  console.log("彩种流程失败: " + fail + "/" + types.length);
})();
