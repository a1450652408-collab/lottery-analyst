/* HTML 结构检查：按标签栈走一遍，报告未闭合/多余闭合，并给出关键节点的父链。
   用法: node _html_check.js [文件] */
const fs = require("fs");
const file = process.argv[2] || "index.html";
const raw = fs.readFileSync(file, "utf8");

/* 把 <script>…</script> 和 <style>…</style> 的内容抹成等长空格，保持行号不变 */
function blank(s, open, close) {
  let out = s, i = 0;
  for (;;) {
    const a = out.indexOf(open, i);
    if (a < 0) break;
    const b = out.indexOf(close, a + open.length);
    if (b < 0) break;
    const end = b + close.length;
    /* 抹内容但保留换行，行号才不会漂 */
    const keep = out.slice(a, end).replace(/[^\n]/g, " ");
    out = out.slice(0, a) + keep + out.slice(end);
    i = end;
  }
  return out;
}
let h = blank(raw, "<script", "</script>");
h = blank(h, "<style", "</style>");
h = blank(h, "<!--", "-->");

const VOID = new Set(["br", "img", "input", "meta", "link", "hr", "source", "area", "base", "col", "embed", "param", "track", "wbr", "!doctype"]);
const re = /<(\/?)([a-zA-Z!][a-zA-Z0-9]*)([^>]*?)(\/?)>/g;
const lineOf = i => h.slice(0, i).split("\n").length;

let m, stack = [], errors = [], ids = {};
while ((m = re.exec(h))) {
  const close = m[1] === "/", name = m[2].toLowerCase(), attrs = m[3], selfClose = m[4] === "/";
  if (name === "!doctype" || VOID.has(name) || selfClose) continue;
  if (!close) {
    const idm = attrs.match(/\bid\s*=\s*["']([^"']+)["']/);
    stack.push({ name, i: m.index, id: idm ? idm[1] : "" });
    if (idm) ids[idm[1]] = { line: lineOf(m.index), depth: stack.length };
  } else {
    if (!stack.length) { errors.push("行" + lineOf(m.index) + " 多余闭合 </" + name + ">"); continue; }
    const top = stack[stack.length - 1];
    if (top.name === name) { stack.pop(); continue; }
    let k = -1;
    for (let j = stack.length - 1; j >= 0; j--) if (stack[j].name === name) { k = j; break; }
    if (k < 0) { errors.push("行" + lineOf(m.index) + " 无匹配闭合 </" + name + ">"); continue; }
    const un = stack.slice(k + 1);
    errors.push("行" + lineOf(m.index) + " </" + name + "> 关闭时内部未闭合: " + un.map(u => "<" + u.name + (u.id ? "#" + u.id : "") + ">@行" + lineOf(u.i)).join(", "));
    stack.length = k;
  }
}

console.log("文件: " + file + "  行数: " + raw.split("\n").length);
console.log("结尾未闭合: " + (stack.map(u => "<" + u.name + (u.id ? "#" + u.id : "") + ">@行" + lineOf(u.i)).join(", ") || "无"));
console.log("结构问题: " + errors.length);
errors.slice(0, 30).forEach(e => console.log("  ✗ " + e));
process.exit(errors.length || stack.length ? 1 : 0);
