#!/usr/bin/env node
/* CI 依赖体检：workflow 里引用的脚本，云端 checkout 到底看不看得见？
 *
 * 为什么有这个脚本（2026-12-04 补）：
 *   2026-11-30 00:44 的 7337f113 在 auto-update.yml 里加了 `python3 scripts/kopt.py`，
 *   但 kopt.py 从未 `git add`。本地有文件所以跑得好好的，云端 checkout 没有 →
 *   Python 报 can't open file、退出码 2 → 后续「数据校验 + 提交推送」全被跳过，
 *   自动更新连续挂了 4 天（Actions #1662~#1684），网站一直显示「数据陈旧」。
 *   当时的「全面体检」只查了 HTML/JS/截图，没有任何一项在查 CI 依赖链 —— 这个盲区就是本脚本要堵的。
 *
 * 检查三件事：
 *   1. workflow 引用的脚本文件在工作区是否存在
 *   2. 该文件是否真的进了 git HEAD 树（不是只躺在本地磁盘）
 *   3. Python 脚本 `from X import` 的本地模块能否解析（排除已知标准库）
 *
 * 用法: node tools/_ci_check.js      有问题 exit 1，可直接串进日常检查
 */
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const WFDIR = path.join(ROOT, ".github", "workflows");

/* 已知可解析的名字（标准库 / 内置模块），不报「找不到本地文件」 */
const STDLIB = new Set([
  "os", "sys", "json", "re", "time", "math", "datetime", "argparse", "collections",
  "urllib", "random", "itertools", "statistics", "functools", "pathlib", "hashlib",
  "subprocess", "shutil", "csv", "io", "typing", "dataclasses", "glob", "string",
  "copy", "traceback", "base64", "calendar", "decimal", "operator", "textwrap",
  "unicodedata", "requests", "pandas", "numpy"
]);

/* 判断文件是否真的进了 HEAD 提交树。
   注意：必须用 execFileSync + try/catch 判成败 —— 不能用 execSync 的返回值，
   因为 `git cat-file -e` 成功时输出为空字符串，而 "" 在 JS 里是 falsy，
   会把「在库里」误判成「不在库里」（本脚本第一版就栽在这，11 个文件全被误杀）。 */
function inHead(p) {
  try {
    execFileSync("git", ["cat-file", "-e", "HEAD:" + p], { cwd: ROOT, stdio: "ignore" });
    return true;
  } catch (e) {
    return false;
  }
}

if (!fs.existsSync(WFDIR)) {
  console.log("没有 .github/workflows/，跳过 CI 依赖体检");
  process.exit(0);
}

const files = fs.readdirSync(WFDIR).filter(f => /\.ya?ml$/i.test(f));
const refRe = /\b(?:python3?|node)\s+([\w./-]+\.(?:py|js))/g;
const refs = new Map(); // 脚本相对路径 -> 引用它的 workflow 集合

for (const f of files) {
  const txt = fs.readFileSync(path.join(WFDIR, f), "utf8");
  let m;
  while ((m = refRe.exec(txt))) {
    const p = m[1].replace(/^\.\//, "");
    if (!refs.has(p)) refs.set(p, new Set());
    refs.get(p).add(f);
  }
}

const errs = [];
const warns = [];

for (const [p, wfs] of refs) {
  const label = p + "   ← " + [...wfs].join(", ");
  const abs = path.join(ROOT, p);

  if (!fs.existsSync(abs)) {
    errs.push("工作区没有这个文件：" + label);
    continue;
  }
  // cat-file -e HEAD:<path> —— 判断是否真的进了提交树（ls-files 只能说明索引/工作区有）
  if (!inHead(p)) {
    errs.push("未入库（HEAD 树里没有，云端 checkout 会缺）：" + label);
    continue;
  }

  // 仅对 python 做本地模块解析检查
  if (/\.py$/.test(p)) {
    const src = fs.readFileSync(abs, "utf8");
    const imports = [...src.matchAll(/^\s*from\s+([\w.]+)\s+import/mg)].map(x => x[1]);
    for (const mod of imports) {
      if (mod.includes(".") || STDLIB.has(mod)) continue;
      const cand = [
        path.join(path.dirname(abs), mod + ".py"),
        path.join(ROOT, mod + ".py")
      ];
      if (!cand.some(c => fs.existsSync(c))) {
        warns.push("import 解析不到本地文件：" + mod + "   (来自 " + p + ")");
      }
    }
  }
}

console.log("CI 依赖体检：" + refs.size + " 个脚本引用，来自 " + files.length + " 个 workflow");
for (const [p, wfs] of refs) {
  console.log("  · " + p + (wfs.size > 1 ? "   (" + wfs.size + " 个 workflow 共用)" : ""));
}
console.log("");

if (errs.length) {
  for (const e of errs) console.log("  ✗ " + e);
} else {
  console.log("  ✓ 全部脚本存在，且都在 HEAD 提交树里");
}
if (warns.length) {
  console.log("");
  for (const w of warns) console.log("  ⚠ " + w);
  console.log("  （⚠ 若该模块由 pip 安装则可忽略；若为本地文件，云端会 ImportError）");
}

if (errs.length) {
  console.log("\n✗ " + errs.length + " 个致命问题 —— 云端 checkout 后这些引用必然失败");
  process.exit(1);
}
console.log("\n✓ CI 依赖完整");
