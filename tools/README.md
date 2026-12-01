# tools/ — 校验与回测脚本

改完 `index.html` 后用这几个脚本验一遍，比靠记忆靠谱。全部从仓库根目录跑：

```bash
node tools/_html_check.js      # ① HTML 标签栈：未闭合/多余闭合
node tools/_id_check.js        # ② id 定义 vs getElementById 引用
node tools/_verify_k21.js      # ③ 抽真实 _k21Card 源码跑 5 张榜单卡
node tools/_tw_verify.js       # ④ 复核「选二~选五·每档两组」8 注号码
node tools/_runtime_check.js   # ⑤ 真浏览器跑 10 彩种（需先起 8765 端口）
```

## 日常三连

```bash
node tools/_html_check.js && node tools/_verify_k21.js && node tools/_runtime_check.js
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
