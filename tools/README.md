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

**2026-12-09 起 ⑥ 已经在流水线里跑**：`auto-update.yml` 第 4 步
「CI dependency self-check」= `node tools/_ci_check.js`。
所以「workflow 点名了某个脚本、但那脚本没入库」这种事故，云端 30 秒内自己就红了，
不再依赖人手记得跑。本地保留这条命令，是为了推之前先自查，少一次红 run。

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
| `_x4_trend_check.js` | 选四「每区一个」走势档诊断：重号占比 + 逐期 walk-forward + 30 期块回测对照 |
| `_x4_dom_check.js` | 真 Chrome 核验选四卡四个档（走势/避重/最热/最温）的号码与追号详情渲染 |
| `_x5_9max.js` | 选五 9 码复式（榜前 9）1495 期命中分布：最高中几个、中7 期次、理论超几何对照 |
| `_pool_max.js` | 榜前 M 个号的命中分布（`node tools/_pool_max.js 9 10 12`）：最常见命中数、历史最高、选五/选十复式各自回款 |

## 数据自愈的三个验证脚本（2026-12-14）

页面里那段 `<script>/* ===== 数据自愈 … */` 不是花架子，改动了就跑一遍：

| 脚本 | 验什么 |
|---|---|
| `_heal_check.js` | 打开页面（数据比上游旧）→ 首屏只补当前彩种、点彩种才补那一个、红牌变「实时」 |
| `_heal_biggap.js` | 把本地砍掉最新 10 期冒充「CI 死了 10 天」，看能不能一次补到无断档（会触发 limit=300 大请求） |
| `_heal_quiet.js` | 数请求数：确认「只问要问的那一个」，不是每次把 8 个彩种全问一遍 |
| `_hn_pace.js` | 摸限流口径用（连发看第几个开始 401） |

三条都要先起 8765：

```bash
python -m http.server 8765 &
node tools/_heal_check.js
```

⚠️ **`api.huiniao.top` 一分钟只放行三四个请求**：第 5 个开始回
`{"code":401,"info":"请求过于频繁,请稍后再试"}`，而 HTTP 状态码**照样是 200**。
所以脚本里必须检查 `j.code !== 1`；不检查就会把「被限流」当成「上游没数据」，
表现为「自愈一直没生效，但也没报错」。测试时每步之间至少隔 7 秒。

## 「自动更新又断了」这件事的最终解法（2026-12-14）

GitHub 的 `schedule` 会**成批丢 slot，也会成批补发**。12-13 的实测记录：

```
12-13 05:23 / 05:26 / 05:35 / 05:36 / 05:43 / 05:59 / 06:17   ← 一小时里连补 7 次
12-13 09:20
（当晚 13:45 / 13:55 / 14:05 / 14:15 / 14:35 / 15:20 / 16:00 UTC 七个 slot：一个都没来）
```

也就是说前一晚欠的账，第二天白天一次性补发；当晚的又欠着。**只要「数据新不新」
由这个调度器决定，就一定会第三次、第四次坏**。12-08 已经坏过一次，那次的补丁
（`wait_for_draw.py` 现场等开奖 + 6 个 cron slot）只解决了「跑早了」，解决不了
「整晚没人跑」——没人跑，就没有人可等。

所以把主人换掉：**浏览器自己补**。页面打开 / 切彩种 / 每 10 分钟，
比对本地最新期与上游最新期，落后就当场拉下来并进 `__LOTTERY_DATA`、清缓存重画。
CI 退化成「预热内嵌快照」，它罢工网站也不至于停在旧期。

顺带修掉的两个哑炮（它们也是「同步成功但页面不动」的元凶）：

1. `index.html` 里两处 `if (typeof cache !== "undefined" && cache) delete cache[t];`
   —— `cache` 是 IIFE 闭包里的私有变量，外面 `typeof` 恒为 `undefined`，
   这句一百年不执行。补进来的数据躺在 `__LOTTERY_DATA` 里，`fetchData` 却照旧返回旧缓存。
2. 同一段里 `if (types[i] === cur) mine = true;` 和 `loadAll(cur)` —— `cur` 同样是私有变量，
   一引用就 `ReferenceError`，而它在 `.then()` 里没人接，整段静默失败。
   于是出现过「⚠️ 已 2 天未更新 · 已联网同步」这种自打嘴巴的状态栏。

现在闭包向外开了两个把手：`window.__kbReload()` / `window.__kbCur()`。

## 「选四·每区一个」那次改动（2026-12-05）

两处是真 bug，一处是口径特性：

1. **推荐号每天变**：`_trendCalc(data, 0)` 用今天这期建榜 → 开奖一次换一套号，
   而卡面写「每月1注×30天 · 每月初换号」。改成锚点 = 上月最后一期（`_x4Off`）。
2. **本月追号详情是事后诸葛**：`localStorage` 存着整月记录，号码一变就整月清零重算 ——
   12-03 的「中4 ¥93」是 12-05 才选出来的号去对 12-03 的奖。现在不写盘，直接结算。
3. **「推荐老是上期号」不是数据错**：`_trendCalc` 里重号项 `rp = cur[n] ? 1 : 0`，
   锚点期开出的号天然 +1 分，而重号是五种形状里最好踩的。1470 期实测 4 码全为上期号
   860 期（58.5%），平均每期含 3.52 个重号。处理办法是加「避重」档（排除漏 0）让两种
   打法可对照，并在卡面直接标「与定号期重合 N 个」，不遮。

坑点：`_x4Data` 最多只收 50 期、且跳过当月那几期，它的 `length` **不能**当 `data` 的偏移用
（第一版就栽在这，算出锚点 2026274 而不是 2026320）。要从 `data` 里扫第一个上月的期号。

## 依赖

- `_tw_verify.js` 里存着 `getNums` / `_trendCalc` / `_trendCmp` 三个函数的**逐字拷贝**，
  其它脚本都 `eval` 它当共享依赖。**index.html 里这三个函数一改，这里必须同步**（`_verify_k21.js`
  会交叉核对签名是否还在）。
- `_runtime_check.js` 硬编码了本机 playwright 路径（`C:/Users/14506/AppData/...`），换机器要改第 4 行。
- 数据一律读 `../data/kl8_500.json`（1500 期，最新在前）。
