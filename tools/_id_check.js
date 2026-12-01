/* 死引用检查：HTML 里定义的 id vs JS 里 getElementById/querySelector 引用的 id
   用法: node _id_check.js [文件] */
const fs = require("fs");
const file = process.argv[2] || "index.html";
const raw = fs.readFileSync(file, "utf8");

/* 1. 收集 <body>…</body> 里定义的 id（<script>/<style> 里出现的 id="x" 不算） */
function blank(s, o, c) {
  let out = s, i = 0;
  for (;;) {
    const a = out.indexOf(o, i);
    if (a < 0) break;
    const b = out.indexOf(c, a + o.length);
    if (b < 0) break;
    const e = b + c.length;
    out = out.slice(0, a) + out.slice(a, e).replace(/[^\n]/g, " ") + out.slice(e);
    i = e;
  }
  return out;
}
let markup = blank(raw, "<script", "</script>");
markup = blank(markup, "<style", "</style>");

const ids = new Set();
for (const m of markup.matchAll(/\sid\s*=\s*["']([^"']+)["']/g)) ids.add(m[1]);

/* 2. 收集 JS 里的引用（原文里搜，含 script 内） */
const refs = new Map(); // id -> [行号...]
const lineOf = i => raw.slice(0, i).split("\n").length;
for (const m of raw.matchAll(/getElementById\(\s*["']([^"']+)["']\s*\)/g)) {
  const id = m[1];
  if (!refs.has(id)) refs.set(id, []);
  refs.get(id).push(lineOf(m.index));
}
for (const m of raw.matchAll(/querySelector(?:All)?\(\s*["']#([A-Za-z0-9_-]+)["']\s*\)/g)) {
  const id = m[1];
  if (!refs.has(id)) refs.set(id, []);
  refs.get(id).push(lineOf(m.index));
}

/* 3. 缺失 = 引用了但 HTML 里没有 */
const missing = [...refs.keys()].filter(id => !ids.has(id)).sort();
console.log("文件: " + file);
console.log("HTML 定义 id: " + ids.size + " 个 · JS 引用 id: " + refs.size + " 个");
console.log("引用了但 HTML 里不存在: " + missing.length);
for (const id of missing) {
  const ls = refs.get(id);
  console.log("  ✗ #" + id + "  被引用于行 " + ls.slice(0, 8).join(", ") + (ls.length > 8 ? " …共" + ls.length + "处" : ""));
}
const unused = [...ids].filter(id => !refs.has(id));
console.log("HTML 有但 JS 从不 getElementById 的 id: " + unused.length + "（多数是 CSS 用，正常）");
process.exit(missing.length ? 1 : 0);
