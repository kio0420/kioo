#!/usr/bin/env python3
"""T01 庫斯克驗算稿 v0.2（不是遊戲程式）。公式與來歷見 docs/RULES.md 第 2 節。
用法：python3 docs/paper-exercise/kursk.py
"""
import json
import random
import sys
from collections import Counter
from datetime import date

day = lambda m, d: (date(1943, m, d) - date(1943, 7, 5)).days  # 7/5 是第 0 天
ANCHOR = [day(4, 15), day(5, 4), day(6, 12), 0]
CASES = {"5/4": day(5, 4), "6/12": day(6, 12), "7/5": 0}
DIG, PANTHER_IN, SICILY = day(4, 1), day(6, 28), day(7, 10)
LEDGER, PANTHER, FERDINAND, RECEIVED = 3147, 200, 89, 1200

# 陣列依序是 4/15、5/4、6/12、7/5；占 7/5 的比例
BASE = dict(
    recv=(.35, .5, 1, 1), old=(.75, .80, .86, .85), new0=.24, new1=.65, newhalf=4,
    gmen=(.80, .85, .95, 1), ggun=(.85, .88, .95, 1), conc=(.75, .90, .98, 1), train=(.93, .96, 1, 1),
    stank=(.50, .63, .82, 1), smen=(.68, .86, .98, 1), sgun=(.68, .86, .98, 1), step=(.45, .60, .85, 1),
    wt=.4, half=5, works=.8, rweight=.5, sgrow=.01, drain=.02, scale=91, hold=.092,
)
STEPPE = .46  # 草原軍區 ÷ 兩方面軍：戰車 .49、人 .43、火砲 .47


def at(v, t):
    """定錨之間直線內插；第一個之前與 7/5 之後維持兩端的值。"""
    if t <= ANCHOR[0]: return v[0]
    for a, b, x, y in zip(ANCHOR, ANCHOR[1:], v, v[1:]):
        if t <= b: return x + (y - x) * (t - a) / (b - a)
    return v[-1]


def tanks(t, p):
    old = LEDGER - PANTHER - RECEIVED * (1 - at(p["recv"], t)) - FERDINAND * (t < day(6, 12))
    new = PANTHER * min(1, max(0, (t - PANTHER_IN) / -PANTHER_IN))
    ready = p["new1"] - (p["new1"] - p["new0"]) * 2 ** (-max(0, t) / 7 / p["newhalf"])
    return old * at(p["old"], t) + new * ready


def attack(t, p):
    w, o = p["wt"], (1 - p["wt"]) / 2
    mix = (tanks(t, p) / tanks(0, p)) ** w * at(p["gmen"], t) ** o * at(p["ggun"], t) ** o
    left = (1 - p["drain"]) ** (max(0, t - SICILY) / 7)
    return p["scale"] * mix * at(p["conc"], t) * at(p["train"], t) * left


def ratio(t, p):
    """守側翼與肩部的兵力是固定的，攻勢再小也省不掉；剩下的才是矛頭。"""
    return (attack(t, p) - p["hold"] * p["scale"]) / defense(t, p)


def defense(t, p):
    w, o = p["wt"], (1 - p["wt"]) / 2
    grow = (1 + p["sgrow"]) ** (max(0, t) / 7)
    front = at(p["stank"], t) ** w * at(p["smen"], t) ** o * at(p["sgun"], t) ** o * grow
    dug = lambda x: 1 - 2 ** (-(x - DIG) / 7 / p["half"])
    f = lambda fr, x, st: fr * (1 + p["works"] * dug(x) / dug(0)) + p["rweight"] * STEPPE * st
    return 100 * f(front, t, at(p["step"], t) * grow) / f(1, 0, 1)


def draw(r):
    """每個假設在合理範圍內平均分布。後一個時間點不會低於前一個。"""
    u = r.uniform
    def rise(*rng):
        out = []
        for lo, hi in rng: out.append(max(u(lo, hi), out[-1] if out else 0))
        return (*out, 1)
    return dict(
        recv=rise((.2, .45), (.35, .65), (1, 1)), old=(u(.65, .85), u(.7, .88), u(.78, .9), u(.8, .88)), new0=u(.1, .5), new1=u(.5, .8), newhalf=u(2, 8),
        gmen=rise((.72, .86), (.80, .90), (.91, .98)), ggun=rise((.78, .9), (.83, .93), (.91, .98)), conc=rise((.6, .9), (.75, 1), (.94, 1)), train=rise((.85, 1), (.88, 1), (.96, 1)),
        stank=rise((.4, .6), (.55, .75), (.75, .92)), smen=rise((.58, .78), (.78, .92), (.93, 1)), sgun=rise((.5, .8), (.7, .95), (.88, 1)), step=rise((.3, .6), (.4, .8), (.7, 1)),
        wt=u(.25, .55), half=u(3, 15), works=u(.4, 1.2), rweight=u(.25, .75), sgrow=u(0, .02), drain=u(0, .04), scale=91, hold=u(.05, .2))


def cancel(taken, back):
    """7/20 南方集團軍群堪用戰車 ÷ 當面蘇軍戰車。taken：被調走的比例；back：蘇軍因為沒打這一仗而多出來的戰車。"""
    return 1707 * (1 - taken) / (2872 + back)


if __name__ == "__main__":
    if "--json" in sys.argv:  # 給 TypeScript 測試核對用
        print(json.dumps([{"day": t, "attack": attack(t, BASE), "defense": defense(t, BASE), "ratio": ratio(t, BASE)} for t in range(-77, 29, 7)], indent=1)); sys.exit()
    print("| 開戰日 | 堪用戰車 | 攻擊力 | 防禦力 | 攻防比 |\n|---|---|---|---|---|")
    for n, t in CASES.items(): print(f"| {n} | {tanks(t, BASE):.0f} | {attack(t, BASE):.0f} | {defense(t, BASE):.0f} | {ratio(t, BASE):.2f} |")
    print("\n逐週：", *(f"{t}:{attack(t, BASE):.0f}/{defense(t, BASE):.0f}" for t in range(-77, 29, 7)))
    r, N = random.Random(1943), 10000
    best, weekly, rs = Counter(), Counter(), {n: [] for n in CASES}
    for _ in range(N):
        p = draw(r); v = {n: ratio(t, p) for n, t in CASES.items()}
        best[max(v, key=v.get)] += 1
        weekly[max(range(-63, 29, 7), key=lambda t: ratio(t, p))] += 1
        for n in v: rs[n].append(v[n])
    print("\n| 開戰日 | 攻防比 5%–95% | 三天裡最高的比例 |\n|---|---|---|")
    for n in CASES: a = sorted(rs[n]); print(f"| {n} | {a[N//20]:.2f}–{a[-N//20]:.2f} | {best[n]/N:.0%} |")
    print("\n逐週最佳（最早 5/3）：", {k: f"{weekly[k]/N:.1%}" for k in sorted(weekly)})
    print("\n單項改到兩端（5/4、6/12、7/5）：")
    mid = lambda k, x: {**BASE, k: (BASE[k][0], x, *BASE[k][2:])}
    for k, lo, hi in (("conc", .75, 1), ("recv", .35, .65), ("train", .88, 1), ("stank", .55, .75), ("smen", .78, .92), ("sgun", .7, .95)):
        print(k, "5/4", *(f"{x}: " + " ".join(f"{ratio(t, mid(k, x)):.2f}" for t in CASES.values()) for x in (lo, hi)))
    for k, lo, hi in (("wt", .25, .55), ("new0", .1, .8), ("half", 3, 15), ("works", .4, 1.2), ("hold", .05, .2), ("rweight", .25, .75)):
        print(k, *(f"{x}: " + " ".join(f"{ratio(t, {**BASE, k: x}):.2f}" for t in CASES.values()) for x in (lo, hi)))
    print("\n史實 7/20：", round(1161 / 2 / 2872, 2))
    for b in (0, 1600): print("取消，蘇軍多", b, [f"{t:.0%}:{cancel(t, b):.2f}" for t in (0, .25, .5, .75)])
