#!/usr/bin/env python3
"""T01 巴格拉基昂權重驗算稿（不是遊戲程式）。公式見 docs/RULES.md 第 3 節。
用法：python3 docs/paper-exercise/bagration.py
"""
import json
import random
import sys
from itertools import product
from math import isclose

SECTORS = "NCS"
PRIOR = {"N": .10, "C": .10, "S": .65, "-": .15}
STEP = 2      # 淨點數每多 STEP 點，可能性比翻倍
THRESH = 4    # 疑點到 THRESH 點，懷疑機率剛好 50%
# 一份假證據第 n 次被同一管道看到時的破綻點數 = LOOK[管道] * n * (1 - 真部隊支撐)
LOOK = {"air": .5, "radio": .25, "pow": .5, "ground": .25}

# (方面, 管道, 方向 +1 集結 / -1 平靜, 點數, 真假, 內容)。真假只給破綻規則用，德軍情報板讀不到。
ALL_FAKE = [
    ("S", "air", 1, 2, 0, "照片出現大批戰車（木板假車）"),
    ("S", "radio", 1, 2, 0, "測到新的軍級電台網（假電台）"),
    ("C", "radio", -1, 1, 0, "通聯量和上月一樣（照稿發報）"),
    ("S", "air", 1, 2, 0, "同一片樹林的戰車更多了（假車加量）"),
    ("C", "ground", -1, 1, 0, "前線照常輪替、照常挖壕（演給人看）"),
    ("S", "radio", 1, 2, 0, "電台網又多一個軍（假電台）"),
    ("S", "air", 1, 2, 0, "第三次拍到，車位沒有變過（假車）"),
    ("S", "ground", 1, 1, 0, "試射砲擊，但彈著稀疏（假砲擊）"),
    ("S", "air", 1, 2, 0, "第四次拍到，地上沒有履帶痕（假車）"),
    ("S", "pow", 1, 2, 0, "逃兵說有大軍到達，細節對不上（受命放話）"),
]
SIX_TRUE = [
    ("S", "air", 1, 2, 1, "拍到戰車集結地（真的戰車部隊）"),
    ("S", "radio", 1, 2, 0, "測到新的軍級電台網（假電台）"),
    ("C", "radio", -1, 1, 0, "通聯量和上月一樣（照稿發報）"),
    ("S", "pow", 1, 2, 1, "俘虜說出戰車部隊番號（真的）"),
    ("C", "ground", -1, 1, 1, "前線照常輪替（守備部隊真的沒換）"),
    ("S", "air", 1, 2, 0, "集結地旁又多一批戰車（假車）"),
    ("C", "pow", 1, 2, 1, "俘虜說後方來了新部隊（真的洩漏）"),
    ("S", "ground", 1, 1, 1, "砲兵試射（真的砲兵）"),
    ("N", "ground", 1, 1, 1, "芬蘭與波羅的海方面砲兵活動增加（真的）"),
    ("S", "air", 1, 2, 0, "鐵路端點新增車隊（假車）"),
]
SUPPORT = {"A": 0.0, "B": 2 / 3}  # 南方的真部隊占「看起來的部隊」多少


def witness(script, support):
    """事實層：把劇本變成德軍看得到的紀錄（拿掉真假，只留下破綻點數）。"""
    looks, out = {}, []
    for s, c, d, p, real, _ in script:
        n = looks[s, c] = looks.get((s, c), 0) + 1
        sup = support if s == "S" else 1.0  # 中央的平靜有真的守備部隊撐著
        out.append((s, c, d, p, 0 if real else LOOK[c] * n * (1 - sup)))
    return out


def channel_points(ev, s, d):
    """同一方面、管道、方向：由大到小，第 2 份算一半、第 3 份算四分之一。"""
    cells = {}
    for e in ev:
        if e[0] == s and e[2] == d:
            cells.setdefault(e[1], []).append(e[3])
    return [sum(p / 2 ** i for i, p in enumerate(sorted(v, reverse=True))) for v in cells.values()]


def combine(a):
    """不同管道互相印證：兩個一樣強的管道加起來算兩倍，弱的只能補自己的份。"""
    return sum(a) + min(sum(a), 2 * (sum(a) - max(a))) if a else 0


def board(ev, prior=PRIOR, step=STEP, thresh=THRESH):
    """德軍情報板：證據集合 -> (四個權重, 各方面明細)。"""
    w, info = {"-": prior["-"]}, {}
    for s in SECTORS:
        up, down = channel_points(ev, s, 1), channel_points(ev, s, -1)
        net = combine(up) - combine(down)
        doubt = min(sum(up), sum(down)) + sum(e[4] for e in ev if e[0] == s)
        q = 1 / (1 + 2 ** (thresh - doubt))
        R = 2 ** (net / step)
        factor = ((1 - q) * R + q) / ((1 - q) + q * R)
        w[s] = prior[s] * factor
        info[s] = (net, doubt, q, factor)
    t = sum(w.values())
    return {k: v / t for k, v in w.items()}, info


def exposed(ev, **kw):
    return next((i for i in range(1, len(ev) + 1) if board(ev[:i], **kw)[1]["S"][2] > .5), None)


def table(name, script, support):
    ev = witness(script, support)
    print(f"\n### {name}\n\n| # | 證據 | 破綻 | 北 | 中 | 南 | 無 | 南方淨點 | 南方疑點 | 南方懷疑 |\n|---|---|---|---|---|---|---|---|---|---|")
    w, i = board([])
    print(f"| 0 | （起始成見） | – | {w['N']:.1%} | {w['C']:.1%} | {w['S']:.1%} | {w['-']:.1%} | 0 | 0 | {i['S'][2]:.0%} |")
    for n in range(1, 11):
        w, i = board(ev[:n])
        assert isclose(sum(w.values()), 1)
        s, c, d, p, _, txt = script[n - 1]
        print(f"| {n} | {dict(N='北', C='中', S='南')[s]}：{txt} | {ev[n-1][4]:.2f} | {w['N']:.1%} | {w['C']:.1%} | {w['S']:.1%} | {w['-']:.1%} | {i['S'][0]:.1f} | {i['S'][1]:.2f} | {i['S'][2]:.0%} |")
    for k in range(200):  # 順序無關：同一批紀錄怎麼排，結果都一樣
        sh = ev[:]; random.Random(k).shuffle(sh)
        assert all(isclose(w[h], board(sh)[0][h], rel_tol=1e-12) for h in w)
    return ev


if __name__ == "__main__":
    if "--json" in sys.argv:  # 給 TypeScript 測試核對用
        out = []
        for script, sup in ((ALL_FAKE, SUPPORT["A"]), (SIX_TRUE, SUPPORT["B"])):
            ev = witness(script, sup)
            steps = [board(ev[:n]) for n in range(11)]
            out.append({"evidence": ev, "weights": [w for w, _ in steps], "doubt": [{s: i[s][2] for s in SECTORS} for _, i in steps]})
        print(json.dumps(out, ensure_ascii=False, indent=1)); sys.exit()
    a = table("甲版：十份全假，南方沒有真部隊", ALL_FAKE, SUPPORT["A"])
    b = table("乙版：六真四假，南方有三分之二是真部隊", SIX_TRUE, SUPPORT["B"])
    print("\n露餡（南方懷疑超過 50%）在第幾份：甲", exposed(a), "乙", exposed(b))
    print("\n| 翻倍點數 | 疑點門檻 | 起始南方 | 甲露餡 | 甲最後南／中 | 乙露餡 | 乙最後南／中 |\n|---|---|---|---|---|---|---|")
    for st, th, south in product((1, 2, 3), (3, 4, 5), (.45, .65)):
        pr = {"N": .1, "C": .1, "S": south, "-": .8 - south}
        kw = dict(prior=pr, step=st, thresh=th)
        wa, wb = board(a, **kw)[0], board(b, **kw)[0]
        print(f"| {st} | {th} | {south:.0%} | {exposed(a, step=st, thresh=th) or '沒有'} | {wa['S']:.0%}／{wa['C']:.0%} | {exposed(b, step=st, thresh=th) or '沒有'} | {wb['S']:.0%}／{wb['C']:.0%} |")
