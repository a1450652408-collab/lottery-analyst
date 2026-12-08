#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""开奖前跑到的更新任务，先等今晚这一期出来，再交给后面的 fetch。

为什么要这个脚本（2026-12-08 事故复盘）
--------------------------------------
自动更新在 20:34（北京）跑完一次 #1712，快乐8 开奖是 21:30，
所以那一次抓到的必然是 12-07 的数据 —— 这不是 bug，是跑早了。
真正的问题是：之后 13:50 / 14:00 / 14:20 / 15:20 / 16:00 UTC
（21:50 / 22:00 / 22:20 / 23:20 / 00:00 北京）五个 cron 全被
GitHub 调度器丢掉，于是整晚再没有一次运行，网站一路停在 12-07，
顶部红牌「已 2 天未更新」。

结论：不能只把「开奖后必须有一次运行」寄托在 cron 上。
这个脚本让「开奖前跑到的那一次」自己等到开奖，把两次运气并成一次。

逻辑
----
1. 读本地 data/kl8_500.json 的最新期号
2. 问数据源最新期号
   - 数据源比本地新 → 直接过（后面的 fetch 会拿到）
   - 一样 → 说明今晚还没开奖
3. 如果当前北京时间和 20:30~21:35 这个窗口有交集，就睡到 21:35 再看一眼
   （窗口内最多等 --max-wait 秒，超了就不等，交给后面的 cron）
4. 永远退出码 0：这里只负责「多等一会儿」，抓不到该由 check_fresh.py 报警

用法
----
    python3 scripts/wait_for_draw.py
    python3 scripts/wait_for_draw.py --wait-start 2030 --wait-until 2135 --max-wait 4200
"""
import argparse
import json
import os
import sys
import time
import urllib.request
from datetime import datetime, timedelta, timezone

PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
KL8_FILE = os.path.join(PROJECT_ROOT, "data", "kl8_500.json")
API = "http://api.huiniao.top/interface/home/lotteryHistory?type=%s&page=1&limit=1"
BJ = timezone(timedelta(hours=8))


def log(msg):
    print("[wait] " + msg, flush=True)


def hhmm_now():
    now = datetime.now(BJ)
    return now, now.hour * 100 + now.minute


def local_latest():
    """本地 kl8 最新期号的 (code, date)"""
    try:
        with open(KL8_FILE, "r", encoding="utf-8") as f:
            rows = json.load(f)
        if rows:
            return str(rows[0].get("p") or ""), str(rows[0].get("d") or "")
    except Exception as e:  # noqa: BLE001
        log("读本地数据失败：%s" % e)
    return "", ""


def remote_latest(timeout=15):
    """数据源最新 kl8 期号的 (code, date)；拿不到返回 (None, None)"""
    try:
        req = urllib.request.Request(API % "klb", headers={"User-Agent": "lottery-analyst/1.0"})
        with urllib.request.urlopen(req, timeout=timeout) as r:
            j = json.loads(r.read().decode("utf-8", "replace"))
        last = (j.get("data") or {}).get("last") or {}
        code = last.get("code")
        if code:
            return str(code), str(last.get("day") or "")
    except Exception as e:  # noqa: BLE001
        log("查数据源失败（不影响后续流程）：%s" % e)
    return None, None


def sleep_until(target_hhmm, hard_cap):
    """睡到当天的 target_hhmm；返回实际睡了多少秒（超硬上限就不睡）"""
    now = datetime.now(BJ)
    target = now.replace(hour=target_hhmm // 100, minute=target_hhmm % 100, second=30, microsecond=0)
    delta = (target - now).total_seconds()
    if delta <= 0:
        return 0
    if delta > hard_cap:
        log("距离开奖还有 %.0f 分钟，超过上限 %.0f 分钟，本次不等" % (delta / 60, hard_cap / 60))
        return -1
    left = delta
    while left > 0:
        step = min(60, left)
        time.sleep(step)
        left -= step
        if int(left) % 300 < 1:
            log("还在等开奖，剩 %.0f 分钟" % (left / 60))
    return delta


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--wait-start", type=int, default=2030, help="从这个北京时刻起才值得等（默认 2030）")
    ap.add_argument("--wait-until", type=int, default=2135, help="等到这个北京时刻（默认 2135，开奖后 5 分钟）")
    ap.add_argument("--max-wait", type=int, default=4200, help="最多等多少秒（默认 4200 = 70 分钟）")
    args = ap.parse_args()

    now, hm = hhmm_now()
    local_code, local_date = local_latest()
    log("现在 %s（北京）· 本地最新 %s %s" % (now.strftime("%Y-%m-%d %H:%M"), local_code or "?", local_date or "?"))

    rem_code, rem_date = remote_latest()
    if rem_code is None:
        log("数据源不可达，跳过等待")
        return 0
    log("数据源最新 %s %s" % (rem_code, rem_date))

    if rem_code > local_code:
        log("数据源已经有新期号，不用等，直接交给 fetch")
        return 0

    if not (args.wait_start <= hm < args.wait_until):
        log("当前时刻不在等待窗口 %04d~%04d，直接过" % (args.wait_start, args.wait_until))
        return 0

    log("数据源还没出今晚这一期，开始等 %04d" % args.wait_until)
    slept = sleep_until(args.wait_until, args.max_wait)
    if slept < 0:
        return 0
    log("等了 %.0f 分钟，回来看一眼" % (slept / 60))

    rem_code, rem_date = remote_latest()
    if rem_code is None:
        log("数据源还是不可达，交给后面的 cron")
    elif rem_code > local_code:
        log("开奖已出：%s %s —— 后面 fetch 会拿到" % (rem_code, rem_date))
    else:
        log("等到了 %04d 但数据源仍无新期（可能延后开奖），交给后面的 cron" % args.wait_until)
    return 0


if __name__ == "__main__":
    sys.exit(main())
