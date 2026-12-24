"""產生分享圖 public/legislative/og.png（1200×630）：左邊標題，右邊用選區地圖畫各選區現任立委的黨籍。

需要 Pillow 與文泉驛正黑字型（不在每日管線裡跑，改版時手動執行一次）：
    python3 legislative/tools/og_image.py
"""

import json
import os
import re

from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
FONT = "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc"
W, H = 1200, 630
BG, INK, MUTED, NAVY, EDGE = (245, 242, 234), (29, 37, 51), (102, 96, 82), (23, 50, 92), (245, 242, 234)
PARTY = {"中國國民黨": (31, 78, 156), "民主進步黨": (27, 138, 58), "台灣民眾黨": (22, 163, 168)}
OTHER = (123, 123, 123)


def load(path):
    with open(os.path.join(ROOT, path), encoding="utf-8") as f:
        return json.load(f)


def rings(d):
    """geo.json 的路徑只用 M（絕對）、l（相對）、z。"""
    out = []
    for part in re.findall(r"M[^M]*", d):
        nums = [float(x) for x in re.findall(r"-?\d+(?:\.\d+)?", part)]
        x, y = nums[0], nums[1]
        pts = [(x, y)]
        for i in range(2, len(nums) - 1, 2):
            x += nums[i]
            y += nums[i + 1]
            pts.append((x, y))
        out.append(pts)
    return out


def main():
    geo = load("public/election-map/geo.json")
    table = load("public/legislative/data/districts-11.json")["districts"]
    legs = load("public/legislative/data/legislators-11.json")["legislators"]
    holder = {}
    for lg in sorted(legs, key=lambda x: x.get("startDate") or ""):
        if lg["seatType"] == "區域" and lg.get("districtCode"):
            holder[lg["districtCode"]] = lg["party"]
    town_code, county_code = {}, {}
    for code, info in table.items():
        if not info["towns"]:
            county_code[info["county"]] = code
        for t in info["towns"]:
            # 被分開的區用村里數較多的選區上色（分享圖太小，畫不出斜線）
            key = f"{info['county']}|{t['town']}"
            if key not in town_code or (t.get("villages") or 999) > town_code[key][1]:
                town_code[key] = (code, t.get("villages") or 999)

    # 金門、連江在地圖上是示意小框，分享圖只畫臺灣本島與澎湖
    skip = {"金門縣", "連江縣"}
    shapes = [(c["d"], county_code[name]) for name, c in geo["counties"].items()
              if name in county_code and name not in skip]
    shapes += [(t["d"], town_code[k][0]) for k, t in geo["towns"].items() if k in town_code]
    xs = [x for path, _ in shapes for ring in rings(path) for x, _ in ring]
    ys = [y for path, _ in shapes for ring in rings(path) for _, y in ring]
    x0, y0, x1, y1 = min(xs), min(ys), max(xs), max(ys)
    scale = min(560 / (x1 - x0), 600 / (y1 - y0))
    ox, oy = W - (x1 - x0) * scale - 40, (H - (y1 - y0) * scale) / 2
    sup = 3  # 先畫三倍大再縮小，邊線比較平滑
    big = Image.new("RGB", (W * sup, H * sup), BG)
    d = ImageDraw.Draw(big)
    for path, code in shapes:
        color = PARTY.get(holder.get(code), OTHER)
        for ring in rings(path):
            pts = [((ox + (x - x0) * scale) * sup, (oy + (y - y0) * scale) * sup) for x, y in ring]
            if len(pts) > 2:
                d.polygon(pts, fill=color, outline=EDGE)
    im = big.resize((W, H), Image.LANCZOS)

    d = ImageDraw.Draw(im)
    f = lambda s: ImageFont.truetype(FONT, s)  # noqa: E731
    d.rectangle((60, 150, 68, 270), fill=NAVY)
    d.text((90, 140), "立法院觀測站", font=f(76), fill=INK)
    d.text((92, 240), "法案走到哪了・委員怎麼投", font=f(34), fill=MUTED)
    for i, t in enumerate(["第 11 屆記名表決、議案進度", "委員投票相似度與選區地圖", "每天從立法院公報自動更新"]):
        d.text((92, 330 + i * 52), t, font=f(30), fill=INK)
    d.text((92, 520), "kio0420.github.io/kioo/legislative", font=f(24), fill=MUTED)
    out = os.path.join(ROOT, "public", "legislative", "og.png")
    im.save(out, optimize=True)
    print(out, os.path.getsize(out))


if __name__ == "__main__":
    main()
