"""M3／M4 的統計：每位委員的投票參與率、黨團一致率、跟黨團不同調的表決，以及委員兩兩一致率。

用法：python3 -I legislative/pipeline/compute.py [--term 11]
讀 public/legislative/data/ 的名冊、表決與議案，寫 stats/legislators-{term}.json 與 stats/similarity-{term}.json。

名詞（about 頁有同樣的說明）：
- 投票參與率：在任期間的記名表決中，有出現在贊成、反對或棄權名單上的比例。
  公報分不出「在場沒按」和「不在場」，所以不叫出席率。
- 黨團多數：同黨團、有投贊成或反對的委員中較多的一方；同票數時該次不算。
- 黨團一致率：委員投贊成或反對、且黨團有多數時，和黨團多數相同的比例。
- 兩兩一致率：兩人都有出現在名單上的表決中，投法相同的比例。預設排除「全院一致」
  （沒有人反對或沒有人贊成）的表決，避免所有人都很像。
"""

import argparse
import collections
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from build import DEFAULT_OUT, write_json  # noqa: E402

MIN_SHARED = 20  # 兩人共同表決少於這個數就不算相似度


def load(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def load_votes(out, term):
    idx_path = os.path.join(out, "votes", f"index-{term}.json")
    if not os.path.exists(idx_path):
        return [], None
    idx = load(idx_path)
    votes, roster = [], None
    for s in idx.get("sessions", []):
        data = load(os.path.join(out, "votes", f"{term}-{s}.json"))
        if roster is None:
            roster = data["roster"]
        elif roster != data["roster"]:
            # 名冊順序不同的檔（名冊更新後還沒重建）：轉成目前的順序
            pos = {lid: k for k, lid in enumerate(data["roster"])}
            for v in data["votes"]:
                v["b"] = "".join(v["b"][pos[lid]] if lid in pos else "." for lid in roster)
        votes += data["votes"]
    return votes, roster


def ideal_points(matrix, dims=2, iters=200):
    """投票矩陣（委員 × 有爭議的表決，Y=+1、N=-1、其他 0）每欄減平均後做 SVD，取前兩維。
    純 Python 的冪次迭代法；113 人 × 上千次表決很快。回傳每位委員的座標（未投票太少的是 None）。"""
    import random
    rows = len(matrix)
    if not rows or not matrix[0]:
        return [None] * rows
    cols = len(matrix[0])
    means = [sum(matrix[i][j] for i in range(rows)) / rows for j in range(cols)]
    X = [[matrix[i][j] - means[j] for j in range(cols)] for i in range(rows)]
    rng = random.Random(42)  # 固定種子，結果可重現
    comps = []
    for _ in range(dims):
        v = [rng.uniform(-1, 1) for _ in range(cols)]
        for _ in range(iters):
            u = [sum(X[i][j] * v[j] for j in range(cols)) for i in range(rows)]
            for prev in comps:  # 和前面的成分正交
                dot = sum(a * b for a, b in zip(u, prev))
                u = [a - dot * b for a, b in zip(u, prev)]
            norm = sum(a * a for a in u) ** 0.5 or 1.0
            u = [a / norm for a in u]
            v = [sum(X[i][j] * u[i] for i in range(rows)) for j in range(cols)]
            vn = sum(a * a for a in v) ** 0.5 or 1.0
            v = [a / vn for a in v]
        comps.append(u)
    # 方向固定：第一維讓國民黨黨團平均為正（只是為了每天畫出來方向一致，沒有價值意涵）
    return comps


def compute(term, out):
    legs = load(os.path.join(out, f"legislators-{term}.json"))["legislators"]
    votes, roster = load_votes(out, term)
    if not votes:
        print("no votes yet; skipping stats")
        return
    by_id = {lg["id"]: lg for lg in legs}
    roster = [lid for lid in roster if lid in by_id] if roster else [lg["id"] for lg in legs]
    pos = {lid: k for k, lid in enumerate(roster)}
    caucus = [by_id[lid].get("caucus") or by_id[lid].get("party") or "無" for lid in roster]
    n = len(roster)

    eligible = [0] * n
    voted = [0] * n
    abstain = [0] * n
    line_votes = [0] * n
    line_agree = [0] * n
    breaks = [[] for _ in range(n)]
    contested = []
    for v in votes:
        b = v["b"]
        if len(b) != n:
            continue
        groups = collections.defaultdict(lambda: [0, 0])
        for k, code in enumerate(b):
            if code == "Y":
                groups[caucus[k]][0] += 1
            elif code == "N":
                groups[caucus[k]][1] += 1
        majority = {c: ("Y" if y > no else "N") for c, (y, no) in groups.items() if y != no}
        t = v.get("tally") or {}
        is_contested = (t.get("yes") or 0) > 0 and (t.get("no") or 0) > 0
        if is_contested:
            contested.append(b)
        for k, code in enumerate(b):
            if code == ".":
                continue
            eligible[k] += 1
            if code in "YNA":
                voted[k] += 1
            if code == "A":
                abstain[k] += 1
            m = majority.get(caucus[k])
            if code in "YN" and m:
                line_votes[k] += 1
                if code == m:
                    line_agree[k] += 1
                else:
                    breaks[k].append(v["voteId"])

    # 投票座標（SVD）：只用有爭議的表決、投票至少 20 次的委員
    code_val = {"Y": 1, "N": -1}
    active = [k for k in range(n) if sum(1 for b in contested if b[k] in "YNA") >= MIN_SHARED]
    matrix = [[code_val.get(b[k], 0) for b in contested] for k in active]
    comps = ideal_points(matrix) if active and contested else []
    points = {}
    if comps:
        for axis, comp in enumerate(comps):
            kmt = [comp[r] for r, k in enumerate(active) if "國民黨" in caucus[k]]
            if kmt and sum(kmt) < 0:
                comps[axis] = [-x for x in comp]
        for r, k in enumerate(active):
            points[roster[k]] = [round(comps[0][r], 4), round(comps[1][r], 4) if len(comps) > 1 else 0]

    # 兩兩一致率（只看有爭議的表決）
    sim = []
    for i in range(n):
        for j in range(i + 1, n):
            shared = same = 0
            for b in contested:
                x, y = b[i], b[j]
                if x in "YNA" and y in "YNA":
                    shared += 1
                    same += x == y
            if shared >= MIN_SHARED:
                sim.append([i, j, round(same / shared, 4), shared])

    def rate(a, b):
        return round(a / b, 4) if b else None

    best = collections.defaultdict(list)
    for i, j, r, s in sim:
        best[i].append((r, j))
        best[j].append((r, i))

    stats = []
    for k, lid in enumerate(roster):
        ranked = sorted(best[k], reverse=True)
        stats.append({
            "id": lid,
            "eligible": eligible[k],
            "voted": voted[k],
            "participation": rate(voted[k], eligible[k]),
            "abstain": abstain[k],
            "lineVotes": line_votes[k],
            "lineAgreement": rate(line_agree[k], line_votes[k]),
            "breaks": breaks[k],
            "mostSimilar": [[roster[j], r] for r, j in ranked[:5]],
            "leastSimilar": [[roster[j], r] for r, j in ranked[-5:][::-1]] if len(ranked) > 5 else [],
        })
    write_json(os.path.join(out, "stats", f"legislators-{term}.json"),
               {"term": term, "votes": len(votes), "contested": len(contested), "legislators": stats})
    write_json(os.path.join(out, "stats", f"ideal-points-{term}.json"),
               {"term": term, "contested": len(contested), "points": points})
    write_json(os.path.join(out, "stats", f"similarity-{term}.json"),
               {"term": term, "roster": roster, "minShared": MIN_SHARED, "contested": len(contested),
                "pairs": sim})
    print(f"::notice::stats: {len(votes)} votes ({len(contested)} contested), {len(sim)} pairs")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--term", type=int, default=11)
    ap.add_argument("--out", default=DEFAULT_OUT)
    a = ap.parse_args()
    compute(a.term, a.out)


if __name__ == "__main__":
    main()
