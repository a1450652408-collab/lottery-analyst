# tools/ — 校验与回测脚本

改完 `index.html` 后用这几个脚本验一遍，比靠记忆靠谱。全部从仓库根目录跑：

```bash
node tools/_html_check.js      # ① HTML 标签栈：未闭合/多余闭合
node tools/_id_check.js        # ② id 定义 vs getElementById 引用
node tools/_verify_k21.js      # ③ 抽真实 _k21Card 源码跑 5 张榜单卡
node tools/_tw_verify.js       # ④ 复核「选二~选五·每档两组」8 注号码
node tools/_runtime_check.js   # ⑤ 真浏览器跑 10 彩种（需先起 8765 端口）
node tools/_ci_check.js        # ⑥ CI 依赖：workflow 引用的脚本是否真的入库
```

## 改过 workflow 就必须跑 ⑥

`_ci_check.js` 检查 `.github/workflows/` 里每一行 `python3 xxx.py` / `node xxx.js`：
文件在不在工作区、**有没有真的进 HEAD 提交树**（`git cat-file -e HEAD:<path>`）、
Python 的 `from X import` 能否解析到本地模块。

**来历**：2026-11-30 的提交给 workflow 加了 `python3 scripts/kopt.py`，
但 kopt.py 从未 `git add` —— 本地跑得好好的，云端 checkout 没有这个文件，
Python 报 `can't open file` 退出码 2，后续「校验 + 提交推送」全跳过，
自动更新连续挂了 4 天（Actions #1662~#1684）。当时体检只查了 HTML/JS/截图，
完全没有查 CI 依赖链。这个脚本就是补那道盲区。

两种错误它都能抓（都做过反向验证）：
```
✗ 工作区没有这个文件：scripts/__ghost__.py
✗ 未入库（HEAD 树里没有，云端 checkout 会缺）：scripts/__ghost2__.py
```

坑点备忘：判断「是否入库」不能用 `execSync` 的返回值 —— `git cat-file -e` 成功时输出空字符串，
而 `""` 是 falsy，会把「在库里」全部误判成「不在库里」。必须 `execFileSync` + try/catch。

## 日常三连

```bash
node tools/_html_check.js && node tools/_verify_k21.js && node tools/_runtime_check.js
```

动了 `.github/workflows/` 或新增脚本后，额外加一条：

```bash
node tools/_ci_check.js
```

`_runtime_check.js` 要先起本地服务：

```bash
python -m http.server 8765 &
node tools/_runtime_check.js
```

## 回测脚本（一次性研究，结论已写进代码注释）

| 脚本 | 干什么 |
|---|---|
| `_pool_bt_final.js` | 四张 21 组卡：号池前 10 vs 前 20 的一等奖对照（含方差膨胀修正） |
| `_pool_paired.js` | 逐期配对 t 检验，判断「前10 更划算」是否只是噪声 |
| `_pool_extra.js` | 撞奖期占比 + 分半稳健性检查 |
| `_pool_check2.js` / `_pool_check3.js` / `_pool_final.js` | 上面几份的中间迭代版本 |
| `_pool10_vs_20.js` | 最早一版（含号池大小扫描 10/12/…/30） |

## 依赖

- `_tw_verify.js` 里存着 `getNums` / `_trendCalc` / `_trendCmp` 三个函数的**逐字拷贝**，
  其它脚本都 `eval` 它当共享依赖。**index.html 里这三个函数一改，这里必须同步**（`_verify_k21.js`
  会交叉核对签名是否还在）。
- `_runtime_check.js` 硬编码了本机 playwright 路径（`C:/Users/14506/AppData/...`），换机器要改第 4 行。
- 数据一律读 `../data/kl8_500.json`（1500 期，最新在前）。
