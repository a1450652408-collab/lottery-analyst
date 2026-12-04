#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
KOPT — Keno Configuration Optimizer (快乐8 配置优化器)

设计前提（由 1500 期数据检验得出，勿删）：
    预测层（猜号码）的可优化空间为 0。
    chi2 = 54.74 (df=79, p=0.98) / 重号 z=-0.63 / 邻号 z=+0.51
    因此本模型只优化"配置"：玩法 k、注数 N、结构 s、母码 m。
    号码池的具体元素不进入目标函数（超几何性质），这是唯一的降维合法性来源。

分层：
    L0 数据层      X ∈ {0,1}^(T×80)
    L1 偏离检测    卡方 / 重号 / 邻号 → 门控
    L2 参数估计    门控放行才启用经验贝叶斯，否则 p̂ ≡ 0.25
    L3 配置优化    max P_hit s.t. 2N≤B, N≤10000
    L4 校准回测    Brier 基准 / 技能分 / 滚动 PIT

用法：
    python3 scripts/kopt.py                 # 读 data/kl8_500.json，写 data/kopt_result.json
    python3 scripts/kopt.py --budget 252    # 只看某一档预算
    python3 scripts/kopt.py --json          # 结果打印到 stdout，不写文件
"""

import argparse
import datetime
import json
import math
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(ROOT, "data")
SRC = os.path.join(DATA_DIR, "kl8_500.json")
OUT = os.path.join(DATA_DIR, "kopt_result.json")

MODEL_VERSION = "KOPT v1.0"
ALPHA = 0.05            # 门控显著性水平
BONFERRONI = 160        # 80 个号 × 2（双侧）
KAPPA = 200             # 经验贝叶斯先验强度（期）
MIN_T_FOR_GATE = 500    # 少于此期数不放行
MAX_NOTES = 10000       # 单票注数上限（规则第十二条）

# 新规则（2025-12-30 起）奖金表，单注 2 元
PAY = {
    5:  {5: 1000, 4: 20, 3: 3},
    6:  {6: 3000, 5: 30, 4: 10, 3: 3, 0: 2},
    7:  {7: 10000, 6: 300, 5: 30, 4: 4, 0: 2},
    8:  {8: 50000, 7: 800, 6: 80, 5: 10, 4: 3, 0: 2},
    9:  {9: 250000, 8: 2000, 7: 225, 6: 22, 5: 5, 4: 3, 0: 2},   # 中9 浮动，取封顶
    10: {10: 5000000, 9: 8000, 8: 720, 7: 80, 6: 5, 5: 3, 0: 2},  # 中10 浮动，取封顶
}

C80_20 = math.comb(80, 20)


# ----------------------------------------------------------------------------
# 概率核（全部解析，不训练）
# ----------------------------------------------------------------------------

def p_single(k):
    """单注中头奖概率 = C(20,k)/C(80,k)"""
    return math.comb(20, k) / math.comb(80, k)


def p_cover(k, n_notes, structure, m=None):
    """
    n_notes 注至少中一次头奖的概率。
      单式：1-(1-p)^N（两注重叠期望 5k/80，接近独立）
      复式：sum_{j>=k} C(m,j)C(80-m,20-j)/C(80,20)
    """
    if structure == "单式":
        return 1.0 - (1.0 - p_single(k)) ** n_notes
    return sum(math.comb(m, j) * math.comb(80 - m, 20 - j) / C80_20
               for j in range(k, min(m, 20) + 1))


def rtp_exact(k):
    """单注期望回收 / 2 元"""
    tot = 0.0
    for hit, amount in PAY[k].items():
        if hit > k or k - hit > 60:
            continue
        tot += math.comb(20, hit) * math.comb(60, k - hit) / math.comb(80, k) * amount
    return tot / 2.0


def r_expected(k, n_notes):
    """期望回收（元）"""
    return n_notes * 2 * rtp_exact(k)


def duptou_payout(k, m):
    """复式 m 码的奖金分布：[(j, {命中档:注数}, 奖金合计, 概率)]"""
    rows = []
    for j in range(0, min(m, 20) + 1):
        detail, total = {}, 0
        for hit, amount in PAY[k].items():
            if hit > j:
                continue
            cnt = math.comb(j, hit) * math.comb(m - j, k - hit)
            if cnt:
                detail[str(hit)] = cnt
                total += cnt * amount
        p = math.comb(m, j) * math.comb(80 - m, 20 - j) / C80_20
        rows.append((j, detail, total, p))
    return rows


# ----------------------------------------------------------------------------
# L1 偏离检测
# ----------------------------------------------------------------------------

def chi2_uniform(X):
    """X: list[list[int]]，每行一期 80 维 0/1。返回 (chi2, df, p, obs)"""
    T, n = len(X), len(X[0])
    obs = [sum(row[i] for row in X) for i in range(n)]
    E = T * 20.0 / n
    chi2 = sum((o - E) ** 2 / E for o in obs)
    df = n - 1
    z = ((chi2 / df) ** (1.0 / 3) - (1 - 2.0 / (9 * df))) / math.sqrt(2.0 / (9 * df))
    p = 0.5 * math.erfc(z / math.sqrt(2))
    return chi2, df, p, obs


def _two_prop_z(a, b, c, d):
    p1 = a / (a + b) if (a + b) else 0.25
    p0 = c / (c + d) if (c + d) else 0.25
    se = math.sqrt(p1 * (1 - p1) / max(a + b, 1) + p0 * (1 - p0) / max(c + d, 1))
    return ((p1 - p0) / se if se else 0.0), p1, p0


def repeat_z(X):
    """重号效应：上期出现 → 本期出现的条件概率 vs 上期未出现"""
    a = b = c = d = 0
    for t in range(len(X) - 1):
        cur, prev = X[t], X[t + 1]
        for i in range(len(cur)):
            if prev[i] and cur[i]:
                a += 1
            elif prev[i]:
                b += 1
            elif cur[i]:
                c += 1
            else:
                d += 1
    return _two_prop_z(a, b, c, d)


def neighbor_z(X):
    """邻号效应：上期 n±1 出现 → 本期 n 出现"""
    a = b = c = d = 0
    n = len(X[0])
    for t in range(len(X) - 1):
        cur, prev = X[t], X[t + 1]
        for i in range(n):
            nb = (i > 0 and prev[i - 1]) or (i < n - 1 and prev[i + 1])
            if nb and cur[i]:
                a += 1
            elif nb:
                b += 1
            elif cur[i]:
                c += 1
            else:
                d += 1
    return _two_prop_z(a, b, c, d)


def dispersion_report(X, block=150):
    """
    离散度自检（必须用不重叠窗口，否则 p 值强相关，KS 检验失效）。

    判读方向很重要：
      p 偏小（χ² 偏大）→ 过离散 → 存在可检验的号偏差，门控可能该放行
      p 偏大（χ² 偏小）→ 欠离散 → 数据比 iid 更均匀 → 热号/冷号策略更无效
    两者都不是"异常"，只是方向不同。
    """
    T = len(X)
    if T < block * 2:
        return None
    ps, chi2s = [], []
    for s in range(0, T - block + 1, block):
        c, _, p, _ = chi2_uniform(X[s:s + block])
        ps.append(p)
        chi2s.append(c)
    if len(ps) < 4:
        return None

    obs = [sum(row[i] for row in X) for i in range(80)]
    E = T * 20.0 / 80
    var_obs = sum((o - E) ** 2 for o in obs) / 79
    var_iid = T * 0.25 * 0.75
    ratio = var_obs / var_iid

    ps_sorted = sorted(ps)
    n = len(ps)
    ks = max(max(abs((i + 1) / n - p), abs(p - i / n)) for i, p in enumerate(ps_sorted))
    crit = 1.36 / math.sqrt(n)
    under = ratio < 0.95

    return {
        "n_blocks": n,
        "block_size": block,
        "p_median": round(ps_sorted[n // 2], 4),
        "p_min": round(ps_sorted[0], 4),
        "dispersion_ratio": round(ratio, 4),
        "ks": round(ks, 4),
        "ks_crit_05": round(crit, 4),
        "verdict": ("欠离散：号码分布比 iid 更均匀，热号/冷号策略更无效（不是可利用信号）"
                    if under else
                    "离散度接近 iid 或偏过离散，继续观察"),
    }


# ----------------------------------------------------------------------------
# L2 参数估计
# ----------------------------------------------------------------------------

def empirical_bayes(obs, T, kappa=KAPPA):
    """p̂ = (O + κ·p0)/(T + κ)，再投影到 Σp̂ = 20"""
    p = [(o + kappa * 0.25) / (T + kappa) for o in obs]
    s = sum(p)
    return [x * 20.0 / s for x in p]


# ----------------------------------------------------------------------------
# L3 配置优化
# ----------------------------------------------------------------------------

def optimize(budget):
    """
    在预算内枚举 (k, 结构)，同时保留两个目标的最优解：
      by_probability — max P(至少中一次头奖)，频率优先
      by_jackpot_ev  — max P_hit × 头奖金额，金额优先
    两者在预算较小时都偏向选五，预算变大后选十会反超（500 万的杠杆）。
    P_hit 对注数单调递增 → 最优必在预算边界，故单式直接取 N=floor(B/2)。
    复式必须整买，comb(m,k) 超过预算或 10000 注即停（m 增大时单调）。
    """
    table = []
    for k in range(5, 11):
        jp = PAY[k].get(k, 0)
        # --- 单式 ---
        n = min(int(budget // 2), MAX_NOTES)
        if n >= 1:
            p = p_cover(k, n, "单式")
            table.append({"k": k, "structure": "单式", "notes": n, "cost": n * 2,
                          "p_hit": p, "interval": (1.0 / p) if p > 0 else None,
                          "jackpot": jp, "jackpot_ev": p * jp,
                          "expected_return": round(r_expected(k, n), 1)})
        # --- 复式 ---
        for m in range(k, min(k + 7, 21)):
            cnt = math.comb(m, k)
            if cnt > MAX_NOTES or cnt * 2 > budget:
                break
            p = p_cover(k, cnt, "复式", m)
            table.append({"k": k, "structure": "复式", "m": m, "notes": cnt, "cost": cnt * 2,
                          "p_hit": p, "interval": (1.0 / p) if p > 0 else None,
                          "jackpot": jp, "jackpot_ev": p * jp,
                          "expected_return": round(r_expected(k, cnt), 1)})
    if not table:
        return None, None, []
    by_prob = max(table, key=lambda r: r["p_hit"])
    by_ev = max(table, key=lambda r: r["jackpot_ev"])
    return by_prob, by_ev, table


# ----------------------------------------------------------------------------
# L4 评价
# ----------------------------------------------------------------------------

def brier_baseline():
    """p=0.25 恒定预测的 Brier = 0.25×0.75"""
    return 0.25 * 0.75


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--budget", type=float, default=None, help="只看某一档预算")
    ap.add_argument("--json", action="store_true", help="只打印不写文件")
    ap.add_argument("--quiet", action="store_true")
    args = ap.parse_args()

    if not os.path.exists(SRC):
        print(f"[KOPT] 找不到 {SRC}", file=sys.stderr)
        return 2

    draws = json.load(open(SRC, encoding="utf-8"))
    draws = sorted(draws, key=lambda x: -int(x["p"]))     # 最新在前
    T = len(draws)
    X = [[1 if (n in d["n"]) else 0 for n in range(1, 81)] for d in draws]

    # ---- L1 ----
    chi2, df, p_val, obs = chi2_uniform(X)
    z_rep, p1_rep, p0_rep = repeat_z(X)
    z_nb, p1_nb, p0_nb = neighbor_z(X)
    thr = ALPHA / BONFERRONI
    gate = (p_val < thr) and (T >= MIN_T_FOR_GATE)

    # ---- L2 ----
    if gate:
        p_hat, mode = empirical_bayes(obs, T), "empirical_bayes"
    else:
        p_hat, mode = [0.25] * 80, "uniform"

    # ---- L3 ----
    budgets = [args.budget] if args.budget else [120, 252, 504, 1000, 1976]
    results = []
    for B in budgets:
        best_p, best_e, _table = optimize(B)
        if not best_p:
            continue
        entry = {"budget": int(B)}
        for tag, pick in (("by_probability", best_p), ("by_jackpot_ev", best_e)):
            if pick is None:
                continue
            r = dict(pick)
            r["rtp"] = round(rtp_exact(r["k"]), 4)
            r["p_hit"] = round(r["p_hit"], 8)
            r["jackpot_ev"] = round(r["jackpot_ev"], 2)
            r["interval"] = round(r["interval"], 2) if r["interval"] else None
            if r["structure"] == "复式":
                r["payout_table"] = {
                    str(j): {"counts": d, "money": mz, "p": round(pr, 6)}
                    for j, d, mz, pr in duptou_payout(r["k"], r["m"]) if mz > 0
                }
            entry[tag] = r
        results.append(entry)

    # ---- L4 ----
    out = {
        "generated_at": datetime.datetime.now().astimezone().isoformat(timespec="seconds"),
        "model": MODEL_VERSION,
        "source": {
            "file": "data/kl8_500.json",
            "periods": T,
            "latest": draws[0]["p"],
            "latest_date": draws[0]["d"],
            "oldest": draws[-1]["p"],
        },
        "L1_detection": {
            "chi2": round(chi2, 3),
            "df": df,
            "p_value": round(p_val, 4),
            "z_repeat": round(z_rep, 3),
            "repeat_rate_after_hit": round(p1_rep * 100, 3),
            "repeat_rate_after_miss": round(p0_rep * 100, 3),
            "z_neighbor": round(z_nb, 3),
            "neighbor_rate": round(p1_nb * 100, 3),
            "baseline_rate": round(p0_nb * 100, 3),
            "threshold": round(thr, 6),
            "gate_open": gate,
            "verdict": ("检测到偏离，已启用偏差估计" if gate
                        else "无统计显著偏离，p̂ 锁定 0.25"),
        },
        "L2_params": {
            "mode": mode,
            "kappa": KAPPA,
            "sum_check": round(sum(p_hat), 6),
            "max_abs_dev_from_025": round(max(abs(x - 0.25) for x in p_hat), 5),
        },
        "L3_optimal": results,
        "L4_metrics": {
            "brier_baseline": round(brier_baseline(), 4),
            "skill_score": 0.0,
            "skill_note": "本模型不预测号码，技能分恒为 0；若显著为正说明过拟合",
            "dispersion": dispersion_report(X),
        },
        "note": ("KOPT 只优化配置（玩法/注数/结构），不预测号码。"
                 "期望回收恒为投入 × RTP，长期不可能为正。"),
    }

    if not args.quiet:
        print(f"[KOPT] {MODEL_VERSION}  {T} 期  最新 {draws[0]['p']} ({draws[0]['d']})")
        print(f"  L1  chi2={chi2:.2f} (df={df}) p={p_val:.4f}  "
              f"重号z={z_rep:+.2f} 邻号z={z_nb:+.2f}  门控={'开' if gate else '关'}")
        print(f"  L2  p̂={mode}  Σ={sum(p_hat):.4f}  最大偏离={max(abs(x - 0.25) for x in p_hat):.4f}")
        for entry in results:
            for tag, label in (("by_probability", "频率最优"), ("by_jackpot_ev", "金额最优")):
                r = entry.get(tag)
                if not r:
                    continue
                s = f"选{r['k']} {r['structure']}"
                if r["structure"] == "复式":
                    s += f"({r['m']}码)"
                iv = f"{r['interval']:9.1f}期" if r["interval"] else "        —"
                print(f"  L3  {int(r['cost']):>5}元 {label}  {s:<12} {r['notes']:>5}注  "
                      f"P_hit={r['p_hit'] * 100:6.3f}%  间隔{iv}  "
                      f"头奖{r['jackpot']:>9,}  头奖期望{r['jackpot_ev']:>8.1f}元")
        dp = out["L4_metrics"]["dispersion"]
        if dp:
            print(f"  L4  离散度 方差比={dp['dispersion_ratio']} (iid=1.0)  "
                  f"分块p中位={dp['p_median']}  n_blocks={dp['n_blocks']}")
            print(f"      {dp['verdict']}")

    if args.json:
        print(json.dumps(out, ensure_ascii=False, indent=2))
        return 0

    os.makedirs(DATA_DIR, exist_ok=True)
    # 幂等写入：除 generated_at 外内容一致就不落盘，避免 CI 每 2 小时产生空提交
    if os.path.exists(OUT):
        try:
            old = json.load(open(OUT, encoding="utf-8"))
        except Exception:
            old = None
        if old is not None:
            a = {k: v for k, v in old.items() if k != "generated_at"}
            b = {k: v for k, v in out.items() if k != "generated_at"}
            if a == b:
                if not args.quiet:
                    print("  → 结果无实质变化，保留原文件（不写入时间戳噪声）")
                return 0

    with open(OUT, "w", encoding="utf-8", newline="\n") as f:
        json.dump(out, f, ensure_ascii=False, indent=2)
        f.write("\n")
    if not args.quiet:
        print(f"  → 已写入 {os.path.relpath(OUT, ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
