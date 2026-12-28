"""把公報「表決結果名單」的一段文字切成委員姓名。

公報的名單是掃描或轉檔來的，常見三種毛病：
  1. 兩個名字黏在一起（李文忠鍾紹和）
  2. 兩個字的名字中間補了全形空白對齊（王　拓）
  3. 換行把一個名字拆開

所以不能只靠空白切。做法是：去掉所有空白得到一串字，記下原本哪些位置有空白，
再用名冊（含別名）做動態規劃切分，挑「不認得的字最少」的切法；同樣好時，
偏好切點剛好落在原本空白上的切法。切不出來的字段收進 unknown。

完全不用 AI，結果可重現。
"""

import re
import unicodedata

# 原住民族名的間隔號在不同轉檔裡寫法不一，統一成「‧」。
# NFKC 會先把全形句點「．」變成半形「.」，所以半形句點也當間隔號（名冊：廖國棟Sufin．Siluko；公報：巴魕剌..）
_DOTS = str.maketrans({"・": "‧", "·": "‧", "•": "‧", "．": "‧", ".": "‧", "ˑ": "‧", "･": "‧"})
_SPACES = set(" \t\r\n\u3000\u00a0")

# 動態規劃的代價
COST_UNKNOWN_CHAR = 100   # 一個字沒對到任何名字
COST_CUT_NO_SPACE = 1     # 切點不在空白上（名字黏在一起時免不了）
COST_SPAN_SPACE = 2       # 一個名字跨過空白（王　拓）
COST_TOKEN = 0.01         # 同分時偏好較少、較長的名字


_LATIN = re.compile(r"[A-Za-z][A-Za-z'’\-]*")


def strip_latin(s: str) -> str:
    """去掉原住民族名的羅馬拼音（伍麗華Saidhai‧Tahovecahe → 伍麗華），只靠漢字部分比對。
    名冊和公報寫法常不同（公報用空白、名冊用間隔號），拼音部分不可靠。
    去掉後落單、旁邊不是漢字的間隔號也一併拿掉。"""
    s = _LATIN.sub(" ", s)
    out = []
    for i, ch in enumerate(s):
        if ch == "‧":
            prev = s[i - 1] if i > 0 else " "
            nxt = s[i + 1] if i + 1 < len(s) else " "
            if prev in _SPACES or nxt in _SPACES or prev == "‧" or nxt == "‧":
                out.append(" ")
                continue
        out.append(ch)
    return "".join(out)


def normalize(name: str) -> str:
    """名字比對用的正規化：全形半形統一、間隔號統一、去拼音、去空白。"""
    s = strip_latin(unicodedata.normalize("NFKC", name).translate(_DOTS))
    return "".join(ch for ch in s if ch not in _SPACES)


class Roster:
    """名冊：正規化名字 → 委員 id。一個名字對到多個 id 時視為同名，交給呼叫端處理。"""

    def __init__(self, entries=()):
        self.by_name = {}
        self.max_len = 1
        self.latin_subs = []  # (regex, 漢字名)：公報只寫族名拼音時換回漢字名
        for key, names in entries:
            self.add(key, names)

    def _add_latin(self, name):
        """名冊「谷辣斯．尤達卡Kolas Yotaka」→ 公報裡的「Kolas Yotaka」或「谷辣斯‧尤達卡 Kolas Yotaka」都換成漢字名，
        之後照一般流程比對。只處理有漢字、也有至少 4 個字母拼音的名字。"""
        s = unicodedata.normalize("NFKC", name).translate(_DOTS)
        m = re.search(r"[A-Za-z]", s)
        if not m:
            return
        cjk, latin = s[: m.start()].strip(" ‧"), s[m.start():]
        words = re.findall(r"[A-Za-z]+", latin)
        if not cjk or sum(len(w) for w in words) < 4:
            return
        cjk_pat = r"\s*‧?\s*".join(re.escape(ch) for ch in cjk.replace("‧", ""))
        latin_pat = r"[\s‧\-]*".join(re.escape(w) for w in words)
        rx = re.compile(rf"(?:{cjk_pat}\s*‧?\s*)?{latin_pat}", re.IGNORECASE)
        if all(r.pattern != rx.pattern for r, _ in self.latin_subs):
            self.latin_subs.append((rx, cjk))

    def add(self, key, names):
        if isinstance(names, str):
            names = [names]
        for n in names:
            self._add_latin(n)
            norm = normalize(n)
            if not norm:
                continue
            ids = self.by_name.setdefault(norm, [])
            if key not in ids:
                ids.append(key)
            self.max_len = max(self.max_len, len(norm))

    def lookup(self, name):
        return self.by_name.get(normalize(name), [])

    def __contains__(self, name):
        return normalize(name) in self.by_name


def split_names(text: str, roster: Roster):
    """回傳 (names, unknown)。names 是名冊裡的正規化姓名，依原文順序；unknown 是切不出來的字段。"""
    raw = unicodedata.normalize("NFKC", text).translate(_DOTS)
    for rx, cjk in roster.latin_subs:
        raw = rx.sub(f" {cjk} ", raw)
    raw = strip_latin(raw)
    chars = []
    space_before = []  # space_before[i]：第 i 個字前面原本有空白
    pending_space = True
    for ch in raw:
        if ch in _SPACES:
            pending_space = True
            continue
        chars.append(ch)
        space_before.append(pending_space)
        pending_space = False
    s = "".join(chars)
    n = len(s)
    if n == 0:
        return [], []
    # 第 n 個位置（結尾）一定可以切
    boundary_ok = space_before + [True]

    INF = float("inf")
    best = [INF] * (n + 1)
    back = [None] * (n + 1)  # (start, kind)  kind: "name" 或 "unk"
    best[0] = 0.0
    for i in range(n):
        if best[i] == INF:
            continue
        cut_cost = 0 if boundary_ok[i] else COST_CUT_NO_SPACE
        # 一個不認得的字
        c = best[i] + COST_UNKNOWN_CHAR + cut_cost
        if c < best[i + 1]:
            best[i + 1], back[i + 1] = c, (i, "unk")
        # 名冊裡的名字
        for L in range(1, min(roster.max_len, n - i) + 1):
            piece = s[i:i + L]
            if piece not in roster.by_name:
                continue
            spans = sum(1 for k in range(i + 1, i + L) if space_before[k])
            c = best[i] + cut_cost + spans * COST_SPAN_SPACE + COST_TOKEN
            if c < best[i + L]:
                best[i + L], back[i + L] = c, (i, "name")

    pieces = []
    j = n
    while j > 0:
        i, kind = back[j]
        pieces.append((s[i:j], kind))
        j = i
    pieces.reverse()

    names, unknown = [], []
    buf = ""
    for piece, kind in pieces:
        if kind == "unk":
            buf += piece
            continue
        if buf:
            unknown.append(buf)
            buf = ""
        names.append(piece)
    if buf:
        unknown.append(buf)
    return names, unknown
