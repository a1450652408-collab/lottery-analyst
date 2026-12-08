#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""抓完数据后自检：数据源真的有新一期，本地却没拿到 → 说明抓取链断了，报红。

为什么需要它
------------
2026-12-08 之前，每次自动更新看起来都是「success」，
哪怕本地数据比数据源落后好几天，run 依然全绿 ——
因为没有任何一步去比对「数据源有什么」和「我拿到了什么」。
于是网站挂了 2 天，Actions 一点声音都没有。

这个脚本补上那道唯一的对照：
    data/kl8_500.json 最新期号  vs  数据源最新期号
    数据源更新 → 退出码 1（Actions 变红，人能看到）
    一样 / 数据源不可达 → 退出码 0（不可达不算抓取链的错，避免误报）

用法：python3 scripts/check_fresh.py
"""
import json
import os
import sys
import urllib.request

PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
KL8_FILE = os.path.join(PROJECT_ROOT, "data", "kl8_500.json")
API = "http://api.huiniao.top/interface/home/lotteryHistory?type=%s&page=1&limit=1"


def local_latest():
    try:
        with open(KL8_FILE, "r", encoding="utf-8") as f:
            rows = json.load(f)
        if rows:
            return str(rows[0].get("p") or ""), str(rows[0].get("d") or "")
    except Exception as e:  # noqa: BLE001
        print("[fresh] 读本地数据失败：%s" % e)
    return "", ""


def remote_latest(timeout=15):
    try:
        req = urllib.request.Request(API % "klb", headers={"User-Agent": "lottery-analyst/1.0"})
        with urllib.request.urlopen(req, timeout=timeout) as r:
            j = json.loads(r.read().decode("utf-8", "replace"))
        last = (j.get("data") or {}).get("last") or {}
        code = last.get("code")
        if code:
            return str(code), str(last.get("day") or "")
    except Exception as e:  # noqa: BLE001
        print("[fresh] 查数据源失败：%s" % e)
    return None, None


def main():
    local_code, local_date = local_latest()
    rem_code, rem_date = remote_latest()
    print("[fresh] 本地 %s %s" % (local_code or "?", local_date or "?"))
    if rem_code is None:
        print("[fresh] 数据源不可达，跳过这项检查（不算抓取链的错）")
        return 0
    print("[fresh] 数据源 %s %s" % (rem_code, rem_date))
    if rem_code > local_code:
        print("::error::数据源已到 %s，本地只有 %s —— 抓取链断了，本次不提交" % (rem_code, local_code))
        return 1
    print("[fresh] 一致，抓取链正常")
    return 0


if __name__ == "__main__":
    sys.exit(main())
