#!/usr/bin/env python3
"""T01 庫斯克四案比較驗算稿（不是遊戲程式）。公式與來歷見 docs/RULES.md 第 2 節。
用法：python3 docs/paper-exercise/kursk.py
"""
import random
from collections import Counter
from datetime import date

DATES = {"5/4": date(1943, 5, 4), "6/12": date(1943, 6, 12), "7/5": date(1943, 7, 5)}
# 有來源的定錨（claim_id 在 RULES）
LEDGER = 3147            # 6/30 德軍攻擊部隊帳面，含待修與運補中
PANTHER, FERDINAND = 200, 89
RECEIVED = 1200          # 3 月到 6 月初收到的戰車與突擊砲
FRONTS, STEPPE = 1607 + 1700, 1630  # 7/1 中央加沃羅涅日；草原軍區
DIG_START = date(1943, 4, 1)

BASE = dict(
    recv=.5,      # 到 5/4 為止，RECEIVED 已收到幾成
    old=(.80, .86, .85), new0=.24,            # 舊車妥善率；豹式頭六天平均堪用率
    conc=(.80, .95, 1.0),                     # 集結完成度
    sov=(.63, .82, 1.0), step=(.60, .85, 1.0),  # 蘇軍戰車、草原軍區，占 7 月的比例
    half=5.0, works=.8, rweight=.5,           # 工事完成一半要幾週；工事加成；預備隊折算
    local=2.4,                                # 攻方集中在一點的倍數
)


def case(i, p):
    day = list(DATES.values())[i]
    dug = lambda d: 1 - 2 ** (-(d - DIG_START).days / 7 / p["half"])
    old = LEDGER - PANTHER - (FERDINAND + RECEIVED * (1 - p["recv"]) if i == 0 else 0)
    new = PANTHER if i == 2 else 0
    g = (old * p["old"][i] + new * p["new0"]) * p["conc"][i] * p["local"]
    w = dug(day) / dug(DATES["7/5"])
    front, res = FRONTS * p["sov"][i], STEPPE * p["step"][i]
    d = front * (1 + p["works"] * w) + p["rweight"] * res
    return dict(old=old, new=new, front=front, res=res, w=w, g=g, d=d, r=g / d)


def draw(r):
    """每個假設在合理範圍內各自平均分布。"""
    u = r.uniform
    s1 = u(.55, .75); t1 = u(.4, .8)
    return dict(recv=u(.35, .65), old=(u(.7, .88), u(.78, .9), u(.8, .88)), new0=u(.1, .5),
                conc=(u(.65, .95), u(.88, 1), 1.0), sov=(s1, u(max(s1, .75), .92), 1.0),
                step=(t1, u(max(t1, .7), 1), 1.0), half=u(3, 15), works=u(.4, 1.2), rweight=u(.25, .75), local=2.4)


def cancel(taken, back):
    """7/20 南方集團軍群堪用戰車 ÷ 當面蘇軍戰車。taken：被調走的比例；back：蘇軍因為沒打這一仗而多出來的戰車。"""
    return 1707 * (1 - taken) / (2872 + back)


if __name__ == "__main__":
    print("| 開戰日 | 舊車 | 新車 | 攻擊力 | 兩方面軍戰車 | 工事 | 草原軍區 | 防禦力 | 攻防比 |\n|---|---|---|---|---|---|---|---|---|")
    for i, n in enumerate(DATES):
        c = case(i, BASE)
        print(f"| {n} | {c['old']:.0f} | {c['new']} | {c['g']:.0f} | {c['front']:.0f} | {c['w']:.0%} | {c['res']:.0f} | {c['d']:.0f} | {c['r']:.2f} |")
    r = random.Random(1943); best, rs = Counter(), [[], [], []]
    N = 10000
    for _ in range(N):
        p = draw(r); v = [case(i, p)["r"] for i in range(3)]
        best[v.index(max(v))] += 1
        for a, x in zip(rs, v): a.append(x)
    print("\n| 開戰日 | 攻防比 5%–95% | 三個日期裡最高的比例 |\n|---|---|---|")
    for i, n in enumerate(DATES):
        a = sorted(rs[i]); print(f"| {n} | {a[N//20]:.2f}–{a[-N//20]:.2f} | {best[i]/N:.0%} |")
    print("\n單項假設改到兩端，攻防比最高的是哪一天：")
    for k, lo, hi in (("recv", .35, .65), ("new0", .1, .8), ("half", 3, 15), ("works", .4, 1.2), ("rweight", .25, .75)):
        print("|", k, "|", " | ".join(f"{x}: " + " ".join(f"{case(i, {**BASE, k: x})['r']:.2f}" for i in range(3)) for x in (lo, hi)), "|")
    for c0 in (.65, .8, .88, .95):
        print("conc 5/4 =", c0, " ".join(f"{case(i, {**BASE, 'conc': (c0, .95, 1.0)})['r']:.2f}" for i in range(3)))
    print("\n史實 7/20：", round(1161 / 2 / 2872, 2))
    for b in (0, 1600):
        print("取消，蘇軍多", b, [f"{t:.0%}:{cancel(t, b):.2f}" for t in (0, .25, .5, .75)])
