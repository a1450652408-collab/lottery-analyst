#!/usr/bin/env python3
"""
每日彩票数据自动更新脚本

从 163.com 自动抓取最新开奖数据（无需硬编码期号）：
1. 访问各彩种首页 → 自动解析最新开奖号码、期号、日期
2. 更新 index_modified.html 中嵌入的 __LOTTERY_DATA（同时同步到 index.html 供 GitHub Pages 使用）
3. 同步 data/*.json 独立数据文件
4. 提交到 GitHub（可选）

调用方式: python scripts/auto_update.py
"""

import re, json, sys, os, time, urllib.request, subprocess
from datetime import datetime
from collections import Counter

# 导入上海地方彩票分析函数
sys.path.insert(0, PROJECT_ROOT := os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from shanghai_lottery import analyze as sh_analyze, analyze_position, analyze_patterns
from shanghai_lottery import predict_sh15x5, predict_ttcx4

HTML_PATH = os.path.join(PROJECT_ROOT, "index_modified.html")
DATA_DIR = os.path.join(PROJECT_ROOT, "data")
KL8_FILE = os.path.join(DATA_DIR, "kl8_500.json")

# 所有彩种配置
# type_key -> (163_base_url, parser_method, max_records)
LOTTERY_CONFIG = {
    "ssq": {"base": "ssq", "parser": "ssq"},    # 双色球: 6红+1蓝
    "dlt": {"base": "dlt", "parser": "dlt"},    # 大乐透: 5前+2后
    "qlc": {"base": "qlc", "parser": "ssq"},    # 七乐彩: 7个标准号
    "kl8": {"base": "kl8", "parser": "kl8"},    # 快乐8: 20个号
    "fc3d": {"base": "fc3d", "parser": "digit"}, # 福彩3D: 3个号
    "pl3": {"base": "pl3", "parser": "digit"},   # 排列三: 3个号
    "pl5": {"base": "pl5", "parser": "digit"},   # 排列五: 5个号
    "qxc": {"base": "qxc", "parser": "digit"},   # 七星彩: 7个号
}

# 各彩种数据文件独立同步映射
INDIVIDUAL_FILES = {
    "ssq": "ssq_data.json",
    "dlt": "dlt_data.json",
    "qlc": "qlc_data.json",
    "kl8": "kl8_500.json",
    "fc3d": "fc3d_data.json",
    "pl3": "pl3_data.json",
    "pl5": "pl5_data.json",
    "qxc": "qxc_data.json",
}

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"

# 天天彩选4独立数据文件
TTCX4_FILE = os.path.join(DATA_DIR, "ttcx4_data.json")
# 天天彩选4分析文件（给shanghai.html用）
TTCX4_ANALYSIS = os.path.join(DATA_DIR, "ttcx4_analysis.json")
# 15选5独立数据文件
SH15X5_FILE = os.path.join(DATA_DIR, "sh15x5_data.json")
# 15选5分析文件（给shanghai.html用）
SH15X5_ANALYSIS = os.path.join(DATA_DIR, "sh15x5_analysis.json")


def fetch_ttcx4():
    """从东方财富获取天天彩选4数据"""
    url = "https://caipiao.eastmoney.com/Result/Category/ttcx4"
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    try:
        resp = urllib.request.urlopen(req, timeout=20)
        html = resp.read().decode("utf-8", errors="replace")
    except Exception as e:
        print(f"  TTCX4 FETCH FAIL: {e}")
        return None

    import re
    results = []
    rows = re.findall(r'<tr>.*?</tr>', html, re.DOTALL)
    for row in rows:
        period_m = re.search(r'href="#(\d{7})"', row)
        if not period_m:
            continue
        period = period_m.group(1)
        nums = [int(n) for n in re.findall(r'class="text-primary">(\d)</span>', row)]
        if len(nums) != 4:
            continue
        if period not in {r["p"] for r in results}:
            results.append({"p": period, "n": nums})

    for m in re.finditer(r'(\d{4}-\d{2}-\d{2})', html):
        day = m.group(1)
        for r in results:
            if "d" not in r and int(r["p"][:4]) == int(day[:4]):
                r["d"] = day
                break

    results.sort(key=lambda x: -int(x["p"]))
    return results


def fetch_sh15x5():
    """从ip.cn获取15选5数据"""
    url = "https://ip.cn/caipiao/15x5.html"
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    try:
        resp = urllib.request.urlopen(req, timeout=15)
        html = resp.read().decode("utf-8", errors="replace")
    except Exception as e:
        print(f"  SH15X5 FETCH FAIL: {e}")
        return None

    import re
    results = []
    rows = re.findall(r'<tr>.*?</tr>', html, re.DOTALL)
    for row in rows:
        period_m = re.search(r'<td>\s*<span>\s*(\d{7})\s*</span>\s*</td>', row)
        if not period_m: continue
        period = period_m.group(1)
        nums = [int(n) for n in re.findall(r'icon-redball[^>]*>(\d+)</span>', row)]
        if len(nums) != 5: continue
        date_m = re.search(r'<td>\s*<span>\s*(\d{2}-\d{2})\s*</span>\s*</td>', row)
        year = period[:4] if period and len(period) >= 4 else str(datetime.now().year)
        date_str = f'{year}-{date_m.group(1)}' if date_m else ''
        results.append({"p": period, "d": date_str, "n": sorted(nums)})

    results.sort(key=lambda x: -int(x["p"]))
    return results


def gen_sh15x5_recommend(data):
    """生成15选5推荐（6码复式连号方案）"""
    from collections import Counter
    from itertools import combinations

    freq = Counter()
    for item in data:
        for n in item['n']:
            freq[n] += 1

    # 取热号Top6做6码复式
    top6 = [n for n, _ in sorted(freq.items(), key=lambda x: -x[1])[:6]]
    tickets = list(combinations(top6, 5))
    return {
        "pool": sorted(top6),
        "tickets": len(tickets),
        "cost": len(tickets) * 2,
        "numbers": [sorted(list(t)) for t in tickets]
    }


def gen_ttcx4_recommend(data):
    """生成天天彩选4推荐（每位置Top2热号）"""
    from collections import Counter
    from itertools import product

    pos_freq = [Counter() for _ in range(4)]
    for item in data:
        for i in range(4):
            pos_freq[i][item['n'][i]] += 1

    picks = []
    for pos in range(4):
        top2 = sorted(pos_freq[pos].items(), key=lambda x: -x[1])[:2]
        picks.append([n for n, _ in top2])

    tickets = list(product(*picks))
    return {
        "picks": picks,
        "tickets": len(tickets),
        "cost": len(tickets) * 2,
        "numbers": [list(t) for t in tickets[:10]]
    }


def fetch_page(ltype_base):
    """访问彩票首页，返回 HTML"""
    url = f"https://sports.163.com/caipiao/lottery/{ltype_base}/"
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    try:
        resp = urllib.request.urlopen(req, timeout=20)
        html = resp.read().decode("utf-8", errors="replace")
        if "404" in html[:500] or len(html) < 1000:
            return None
        return html
    except Exception as e:
        print(f"  FETCH FAIL: {e}")
        return None


def extract_basic_info(html):
    """从HTML中提取期号和日期"""
    # 期号: <span>2026151期</span>
    m = re.search(r'<span[^>]*>(\d+?)期</span>', html)
    period = m.group(1) if m else None

    # 日期: <span>开奖日期: 2026-06-10</span>
    m = re.search(r'开奖日期:\s*(\d{4}-\d{2}-\d{2})', html)
    date_str = m.group(1) if m else None

    return period, date_str


def parse_balls_by_class(html):
    """按CSS class提取号码球"""
    # 所有 lottery-ball
    all_balls = re.findall(r'lottery-ball[^>]*>(\d+)</span>', html)
    # 红色球 (ssq红球/dlt前区)
    red_balls = re.findall(r'lottery-ball\s+bg-red-\d+[^>]*>(\d+)</span>', html)
    # 蓝色球 (ssq蓝球/dlt后区)
    blue_balls = re.findall(r'lottery-ball\s+bg-blue[^>]*>(\d+)</span>', html)

    return {
        "all": [int(n) for n in all_balls] if all_balls else [],
        "red": [int(n) for n in red_balls] if red_balls else [],
        "blue": [int(n) for n in blue_balls] if blue_balls else [],
    }


def parse_entry(html, period, date_str, parser_type):
    """按彩种解析开奖条目"""
    if not period or not date_str:
        return None

    balls = parse_balls_by_class(html)

    if parser_type == "ssq":
        # 6红+1蓝
        if len(balls["red"]) >= 6 and len(balls["blue"]) >= 1:
            return {
                "p": period,
                "d": date_str,
                "r": sorted(balls["red"][:6]),
                "b": balls["blue"][0],
            }
        # fallback: 按顺序前6个是红，最后1个是蓝
        if len(balls["all"]) >= 7:
            return {
                "p": period,
                "d": date_str,
                "r": sorted(balls["all"][:6]),
                "b": balls["all"][6],
            }

    elif parser_type == "dlt":
        # 5前+2后
        if len(balls["red"]) >= 5 and len(balls["blue"]) >= 2:
            return {
                "p": period,
                "d": date_str,
                "r": sorted(balls["red"][:5]),
                "b": sorted(balls["blue"][:2]),
            }
        # fallback: 前5前区，后2后区
        if len(balls["all"]) >= 7:
            return {
                "p": period,
                "d": date_str,
                "r": sorted(balls["all"][:5]),
                "b": sorted(balls["all"][5:7]),
            }

    elif parser_type == "kl8":
        # 20个号（快乐8没有红蓝之分）
        if len(balls["all"]) >= 20:
            return {
                "p": period,
                "d": date_str,
                "n": sorted(balls["all"][:20]),
            }
        # 有些页面 class 可能不带 bg 前缀
        all_nums = re.findall(r'lottery-ball[^>]*>(\d+)</span>', html)
        nums = [int(n) for n in all_nums]
        if len(nums) >= 20:
            return {
                "p": period,
                "d": date_str,
                "n": sorted(nums[:20]),
            }

    elif parser_type == "digit":
        # 数字彩：fc3d(3), pl3(3), pl5(5), qxc(7)
        counts = {"fc3d": 3, "pl3": 3, "pl5": 5, "qxc": 7}
        count = counts.get("fc3d", 3)  # fallback

    return None


def parse_digit_entry(html, period, date_str, num_count):
    """解析数字彩（fc3d/pl3/pl5/qxc）"""
    balls = parse_balls_by_class(html)
    all_nums = balls["all"]
    
    # 尝试用所有 lottery-ball
    if len(all_nums) >= num_count:
        return {
            "p": period,
            "d": date_str,
            "n": all_nums[:num_count],
        }
    
    # fallback: 重新抓一遍
    all_fallback = re.findall(r'lottery-ball[^>]*>(\d+)</span>', html)
    nums = [int(n) for n in all_fallback]
    if len(nums) >= num_count:
        return {
            "p": period,
            "d": date_str,
            "n": nums[:num_count],
        }
    
    return None


def read_existing_data():
    """从 index_modified.html 读取现有数据（newline="" 保留原始行尾 CRLF/LF）"""
    with open(HTML_PATH, "r", encoding="utf-8", newline="") as f:
        html = f.read()

    m = re.search(r"window\.__LOTTERY_DATA\s*=\s*(\{.+?\});", html, re.DOTALL)
    if not m:
        print("ERROR: Cannot find __LOTTERY_DATA in HTML")
        sys.exit(1)

    data = json.loads(m.group(1))
    return html, data, m.start(), m.end()


def write_html(html, data, data_start, data_end):
    """写回 HTML，并同步到 index.html / deploy/index.html（三份必须一致，保留行尾）"""
    json_str = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    new_html = html[:data_start] + "window.__LOTTERY_DATA = " + json_str + ";" + html[data_end:]

    targets = [HTML_PATH,
               os.path.join(PROJECT_ROOT, "index.html"),
               os.path.join(PROJECT_ROOT, "deploy", "index.html")]
    for path in targets:
        try:
            os.makedirs(os.path.dirname(path), exist_ok=True)
            with open(path, "w", encoding="utf-8", newline="") as f:
                f.write(new_html)
            print(f"  ✅ HTML written: {path}")
        except OSError as e:
            print(f"  ⚠️ HTML 写入失败 {path}: {e}")


def sync_individual_file(data, type_key):
    """将某彩种数据同步到独立 data/*.json 文件"""
    items = data.get(type_key, [])
    if not items:
        return

    filename = INDIVIDUAL_FILES.get(type_key)
    if not filename:
        return

    filepath = os.path.join(DATA_DIR, filename)
    os.makedirs(DATA_DIR, exist_ok=True)

    # 保持 KL8 最多 1500 条，其他最多 100 条
    if type_key == "kl8":
        save = items[:1500]
    else:
        save = items[:150]

    with open(filepath, "w", encoding="utf-8") as f:
        json.dump(save, f, ensure_ascii=False, separators=(",", ":"))
    
    latest = save[0]
    print(f"  ✅ {filename}: {len(save)}条, 最新={latest.get('p','?')} ({latest.get('d','?')})")


def sync_all_data_files(data):
    """同步所有彩种的独立文件"""
    print("\n--- Sync data files ---")
    for type_key in INDIVIDUAL_FILES:
        sync_individual_file(data, type_key)


def main():
    print("=" * 55)
    print("  Lottery Data Auto-Update (auto-detect periods)")
    print("=" * 55)

    # 读取现有数据
    html, data, ds, de = read_existing_data()

    updated_types = []
    skipped_types = []
    failed_types = []

    num_count_map = {"fc3d": 3, "pl3": 3, "pl5": 5, "qxc": 7}

    for type_key, config in LOTTERY_CONFIG.items():
        base = config["base"]
        parser = config["parser"]

        print(f"\n--- {type_key} ---")

        if type_key not in data:
            print(f"  SKIP: not in data config")
            continue

        # 1. 获取最新开奖页
        print(f"  Fetching {base}/ ...")
        page_html = fetch_page(base)
        if not page_html:
            print(f"  FAIL: Cannot fetch")
            failed_types.append(type_key)
            continue

        time.sleep(0.2)  # 礼貌间隔

        # 2. 提取期号和日期
        period, date_str = extract_basic_info(page_html)
        if not period or not date_str:
            print(f"  FAIL: Cannot extract period/date from HTML")
            failed_types.append(type_key)
            continue

        print(f"  最新: {period}期 ({date_str})")

        # 3. 检查是否已存在
        existing = data[type_key]
        existing_periods = {item.get("p") for item in existing}
        if period in existing_periods:
            print(f"  ✅ ALREADY EXISTS")
            skipped_types.append(type_key)
            continue

        # 4. 解析号码
        if parser == "digit":
            num_count = num_count_map.get(type_key, 3)
            entry = parse_digit_entry(page_html, period, date_str, num_count)
        elif parser == "kl8":
            entry = parse_entry(page_html, period, date_str, "kl8")
        elif parser == "dlt":
            entry = parse_entry(page_html, period, date_str, "dlt")
        else:  # ssq (ssq / qlc)
            entry = parse_entry(page_html, period, date_str, "ssq")

        if not entry:
            print(f"  FAIL: Cannot parse numbers")
            failed_types.append(type_key)
            continue

        # 5. 输出号码
        if "r" in entry and "b" in entry:
            print(f"  红:{entry['r']} 蓝:{entry['b']}")
        elif "n" in entry:
            print(f"  号: {entry['n']}")

        # 6. 插入最新
        existing.insert(0, entry)
        updated_types.append(type_key)
        print(f"  ✅ UPDATED: {period} ({date_str})")

    # 写回 HTML
    if updated_types:
        write_html(html, data, ds, de)
    else:
        print("\n⚠️ No new data to update.")

    # 同步独立数据文件
    sync_all_data_files(data)

    # ===== 天天彩选4（独立数据源：东方财富） =====
    print("\n--- ttcx4 (天天彩选4) ---")
    try:
        ttcx4_data = fetch_ttcx4()
        if ttcx4_data and len(ttcx4_data) > 0:
            # 保存数据文件
            with open(TTCX4_FILE, "w", encoding="utf-8") as f:
                json.dump(ttcx4_data, f, ensure_ascii=False, separators=(",", ":"))
            latest = ttcx4_data[0]
            print(f"  ✅ {len(ttcx4_data)}条, 最新={latest['p']}({latest.get('d','?')})")

            # 生成推荐
            rec = gen_ttcx4_recommend(ttcx4_data)
            print(f"  推荐: 每位置{rec['picks']} → {rec['tickets']}注={rec['cost']}元/天")

            # 存到 __LOTTERY_DATA（嵌入网站）
            data["ttcx4"] = ttcx4_data

            # 生成分析文件（给 shanghai.html 用）
            try:
                a = sh_analyze(ttcx4_data, (0, 9))
                pos = analyze_position(ttcx4_data)
                pat = analyze_patterns(ttcx4_data)
                if a:
                    p = predict_ttcx4(ttcx4_data)
                    analysis_out = {
                        "type": "ttcx4",
                        "date": datetime.now().strftime("%Y-%m-%d"),
                        "data": ttcx4_data,
                        "analysis": a,
                        "position": pos,
                        "patterns": pat,
                        "prediction": p
                    }
                    with open(TTCX4_ANALYSIS, "w", encoding="utf-8") as f:
                        json.dump(analysis_out, f, ensure_ascii=False, indent=2)
                    print(f"  ✅ ttcx4_analysis.json 已生成")
            except Exception as ae:
                print(f"  ⚠️ ttcx4分析生成失败: {ae}")
        else:
            print("  ⚠️ 无数据")
            failed_types.append("ttcx4")
    except Exception as e:
        print(f"  ❌ FAIL: {e}")
        import traceback; traceback.print_exc()
        failed_types.append("ttcx4")

    # ===== 15选5（独立数据源：ip.cn） =====
    print("\n--- sh15x5 (15选5) ---")
    try:
        sh15x5_data = fetch_sh15x5()
        if sh15x5_data and len(sh15x5_data) > 0:
            with open(SH15X5_FILE, "w", encoding="utf-8") as f:
                json.dump(sh15x5_data, f, ensure_ascii=False, separators=(",", ":"))
            latest = sh15x5_data[0]
            print(f"  [OK] {len(sh15x5_data)}条, 最新={latest['p']}({latest.get('d','?')})")
            rec = gen_sh15x5_recommend(sh15x5_data)
            print(f"  推荐: 6码池{rec['pool']} -> {rec['tickets']}注={rec['cost']}元/天")
            data["sh15x5"] = sh15x5_data

            # 生成分析文件（给 shanghai.html 用）
            try:
                a = sh_analyze(sh15x5_data, (1, 15))
                if a:
                    p = predict_sh15x5(sh15x5_data)
                    analysis_out = {
                        "type": "sh15x5",
                        "date": datetime.now().strftime("%Y-%m-%d"),
                        "data": sh15x5_data,
                        "analysis": a,
                        "prediction": p
                    }
                    with open(SH15X5_ANALYSIS, "w", encoding="utf-8") as f:
                        json.dump(analysis_out, f, ensure_ascii=False, indent=2)
                    print(f"  ✅ sh15x5_analysis.json 已生成")
            except Exception as ae:
                print(f"  ⚠️ sh15x5分析生成失败: {ae}")
        else:
            print("  [WARN] 无数据")
    except Exception as e:
        print(f"  [FAIL] {e}")
        import traceback; traceback.print_exc()
        failed_types.append("sh15x5")

    # 写回 HTML（含ttcx4和sh15x5数据）
    write_html(html, data, ds, de)

    # ===== 快乐8 橙紫卡命中记录（追加当天）=====
    try:
        # node 版本目录可能带后缀(如 22.22.2-3)，动态探测 node.exe，避免写死版本号再次失效
        _node_root = os.path.expanduser(r"C:\Users\14506\.workbuddy\binaries\node\versions")
        node_exe = None
        if os.path.isdir(_node_root):
            for _vdir in sorted(os.listdir(_node_root), reverse=True):
                _cand = os.path.join(_node_root, _vdir, "node.exe")
                if os.path.isfile(_cand):
                    node_exe = _cand
                    break
        if not node_exe:
            raise FileNotFoundError("node.exe 未找到")
        backup_script = os.path.join(PROJECT_ROOT, "scripts", "backup_orange_purple_hits.js")
        # ⚠️ 清空 NODE_OPTIONS，否则 --use-system-ca 会导致 Node 22.x 报错退出
        clean_env = os.environ.copy()
        clean_env.pop("NODE_OPTIONS", None)
        r = subprocess.run([node_exe, backup_script], cwd=PROJECT_ROOT, capture_output=True, text=True, timeout=60, env=clean_env)
        if r.returncode == 0:
            print("\n--- 快乐8 橙紫卡命中记录 ---")
            for line in r.stdout.strip().split("\n"): print(f"  {line}")
        else:
            print(f"\n  ⚠️ 橙紫卡备份失败 (code={r.returncode}): {r.stderr[:300]}")
    except Exception as e:
        print(f"\n  ⚠️ 橙紫卡备份异常: {e}")

    # ===== 全彩种推荐历史备份（选一~选十 + 数字彩 + 乐透型） =====
    print("\n--- 全彩种推荐历史备份 ---")
    try:
        backup_all_script = os.path.join(PROJECT_ROOT, "scripts", "backup_all_recs.py")
        r = subprocess.run([sys.executable, backup_all_script], cwd=PROJECT_ROOT, capture_output=True, text=True, timeout=120)
        if r.returncode == 0:
            for line in r.stdout.strip().split("\n"):
                if line.strip() and not line.startswith("kl8(") and not line.startswith("ssq(") and not line.startswith("dlt(") and not line.startswith("qlc(") and "=" not in line[:3]:
                    print(f"  {line}")
        else:
            print(f"  ⚠️ 全彩种备份失败 (code={r.returncode}): {r.stderr[:200]}")
    except Exception as e:
        print(f"  ⚠️ 全彩种备份异常: {e}")

    # ===== 生成所有彩种推荐号码并保存 =====
    print("\n--- 生成所有彩种推荐号码 ---")
    try:
        gen_script = os.path.join(os.path.dirname(__file__), "gen_recommendations.py")
        r = subprocess.run([sys.executable, gen_script], cwd=PROJECT_ROOT, capture_output=True, text=True, timeout=120)
        if r.returncode == 0:
            for line in r.stdout.strip().split("\n"): print(f"  {line}")
        else:
            print(f"  ⚠️ 推荐生成失败: {r.stderr[:300]}")
    except Exception as e:
        print(f"  ⚠️ 推荐生成异常: {e}")

    # ===== 快乐8 走势深度分析（冷温热+组合模式） =====
    print("\n--- 快乐8 走势深度分析 ---")
    try:
        trend_script = os.path.join(os.path.dirname(__file__), "kl8_trend_deep.py")
        r = subprocess.run([sys.executable, trend_script], cwd=PROJECT_ROOT, capture_output=True, text=True, timeout=30)
        if r.returncode == 0:
            for line in r.stdout.strip().split("\n"):
                if line.strip():
                    print(f"  {line}")
        else:
            print(f"  ⚠️ 趋势分析失败: {r.stderr[:200]}")
    except Exception as e:
        print(f"  ⚠️ 趋势分析异常: {e}")

    # ===== 数字彩深度分析（福彩3D/排列三/排列五） =====
    print("\n--- 数字彩深度分析 ---")
    try:
        digit_script = os.path.join(os.path.dirname(__file__), "digit_analysis.py")
        r = subprocess.run([sys.executable, digit_script], cwd=PROJECT_ROOT, capture_output=True, text=True, timeout=30)
        if r.returncode == 0:
            for line in r.stdout.strip().split("\n"):
                if line.strip():
                    print(f"  {line}")
        else:
            print(f"  ⚠️ 数字彩分析失败: {r.stderr[:200]}")
    except Exception as e:
        print(f"  ⚠️ 数字彩分析异常: {e}")

    # ===== 数字彩历史数据扩充（365期全量） =====
    print("\n--- 数字彩历史数据扩充 ---")
    try:
        expand_script = os.path.join(os.path.dirname(__file__), "fetch_digit_history.py")
        r = subprocess.run([sys.executable, expand_script], cwd=PROJECT_ROOT, capture_output=True, text=True, timeout=120)
        if r.returncode == 0:
            for line in r.stdout.strip().split("\n"):
                if line.strip():
                    print(f"  {line}")
        else:
            print(f"  ⚠️ 数据扩充失败: {r.stderr[:200]}")
    except Exception as e:
        print(f"  ⚠️ 数据扩充异常: {e}")

    # ===== 数字彩深度分析（7因子模型） =====
    print("\n--- 数字彩深度分析 ---")
    try:
        deep_script = os.path.join(os.path.dirname(__file__), "digit_deep_analysis.py")
        r = subprocess.run([sys.executable, deep_script], cwd=PROJECT_ROOT, capture_output=True, text=True, timeout=180)
        for line in r.stdout.strip().split("\n"):
            if line.strip():
                print(f"  {line}")
        if r.returncode != 0:
            print(f"  ⚠️ 深度分析异常: {r.stderr[:200]}")
    except Exception as e:
        print(f"  ⚠️ 深度分析异常: {e}")

    # ===== KOPT 配置优化（偏离检测 + 预算最优解）=====
    print("\n--- KOPT 配置优化 ---")
    try:
        kopt_script = os.path.join(os.path.dirname(__file__), "kopt.py")
        r = subprocess.run([sys.executable, kopt_script], cwd=PROJECT_ROOT,
                           capture_output=True, text=True, timeout=120)
        for line in r.stdout.strip().split("\n"):
            if line.strip():
                print(f"  {line}")
        if r.returncode != 0:
            print(f"  ⚠️ KOPT 异常: {r.stderr[:200]}")
    except Exception as e:
        print(f"  ⚠️ KOPT 异常: {e}")

    # 汇总
    print("\n" + "=" * 55)
    if updated_types:
        print(f"✅ UPDATED: {', '.join(updated_types)}")
    if skipped_types:
        print(f"⏭️  SKIP (已有): {', '.join(skipped_types)}")
    if failed_types:
        print(f"❌ FAILED: {', '.join(failed_types)}")
    print("=" * 55)

    # 自动 Git 提交+推送（避免依赖AI agent的shell环境）
    _auto_git_push(PROJECT_ROOT, updated_types or skipped_types)

    return len(updated_types) > 0


def _auto_git_push(project_root, has_changes):
    """自动 commit + push 到 GitHub（推送时临时清除代理环境变量，避免代理认证干扰）"""
    import subprocess, os

    # 先保存并临时清除代理（add/commit 不需要代理），push 时再恢复
    _proxy_keys = ["HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy"]
    _saved = {}
    for k in _proxy_keys:
        v = os.environ.pop(k, None)
        if v is not None:
            _saved[k] = v

    def _restore_proxy():
        for k, v in _saved.items():
            os.environ[k] = v

    try:
        today_str = datetime.now().strftime("%Y-%m-%d")
        r = subprocess.run(
            ["git", "add", "index_modified.html", "index.html", "deploy/index.html", "data/", "scripts/auto_update.py", "scripts/backup_orange_purple_hits.js", "scripts/backup_all_recs.py", "scripts/kl8_trend_deep.py", "scripts/digit_deep_analysis.py", "scripts/gen_recommendations.py", "scripts/kopt.py"],
            cwd=project_root, capture_output=True, text=True, timeout=30
        )
        if r.returncode != 0:
            print(f"  ⚠️ git add: {r.stderr.strip()[:100]}")
        
        r = subprocess.run(
            ["git", "diff", "--cached", "--quiet"],
            cwd=project_root, capture_output=True, text=True, timeout=15
        )
        if r.returncode == 0:
            print("  ⏭️  Git: 无变更，跳过推送")
            _restore_proxy()
            return
        
        r = subprocess.run(
            ["git", "commit", "-m", f"data: auto-update {today_str}"],
            cwd=project_root, capture_output=True, text=True, timeout=30
        )
        if r.returncode == 0:
            print(f"  ✅ Git commit: {r.stdout.strip()[:80]}")
        else:
            print(f"  ⚠️ Git commit: {r.stderr.strip()[:150]}")

        # 用 os.environ 传干净的 env（保留代理，国内访问 GitHub 必需）
        clean_env = {k: v for k, v in os.environ.items()}
        # GIT_TERMINAL_PROMPT=0 防止 git 在无交互环境下卡死
        clean_env["GIT_TERMINAL_PROMPT"] = "0"

        r = subprocess.run(
            ["git", "push", "origin", "master"],
            cwd=project_root, capture_output=True, text=True, timeout=60,
            env=clean_env
        )
        if r.returncode == 0:
            print(f"  ✅ Git push: {r.stdout.strip()[:80]}")
        else:
            err_msg = r.stderr.strip()[:200]
            print(f"  ⚠️ Git push 失败: {err_msg}")
            # 如果是因为没有凭据，给出提示
            if "could not read Username" in err_msg or "401 Unauthorized" in err_msg:
                print(f"  💡 提示: GitHub 凭据过期，请运行 'git push' 重新认证，或配置 Personal Access Token")
    except Exception as e:
        print(f"  ⚠️ Git自动推送异常: {e}")
    finally:
        _restore_proxy()


if __name__ == "__main__":
    main()
