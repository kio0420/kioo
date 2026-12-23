"""從院會紀錄文字找出每一次記名表決，切出贊成／反對／棄權名單並驗證人數。

輸入是一段公報文字（LYAPI gazette_agenda 的處理後 TXT，或 g0v ly-gazette 的 Markdown）。
輸出每次表決一筆 dict，格式見規格書 §3.2（ballots 由呼叫端用委員 id 組）。
"""

import re

from cnnum import cn_to_int
from names import Roster, normalize, split_names

HEADER = "表決結果名單"
CATEGORY = re.compile(r"^\s*(?:[一二三四]、)?\s*(贊成|反對|棄權)(?:者)?\s*[：:]\s*([^\s人]*)\s*人")
# 只由漢字、間隔號與空白組成的一行，視為名單內容
NAME_LINE = re.compile(r"^[\u3400-\u9fff\uf900-\ufaff‧・·．\s\u3000]+$")
PRESENT = re.compile(r"在場委員\s*([0-9０-９零〇○一二兩三四五六七八九十百千]+)\s*人")
VOTE_CODE = {"贊成": "Y", "反對": "N", "棄權": "A"}
LOOKBACK = 3000  # 往前找「在場委員 N 人」與動議說明的字數


def _lines_with_offsets(text):
    pos = 0
    for line in text.splitlines(keepends=True):
        yield pos, line.rstrip("\r\n")
        pos += len(line)


def find_vote_blocks(text):
    """回傳原始表決區塊清單：{offset, line, categories: {贊成: {count, text}}, context}。"""
    lines = list(_lines_with_offsets(text))
    blocks = []
    prev_end = 0  # 上一個名單結束的位置；「在場委員」只往回找到這裡，免得拿到上一次表決的數字
    i = 0
    while i < len(lines):
        off, line = lines[i]
        if HEADER not in line:
            i += 1
            continue
        block = {"offset": off, "line": i + 1, "categories": {}, "countErrors": []}
        j = i + 1
        current = None
        while j < len(lines):
            _, ln = lines[j]
            m = CATEGORY.match(ln)
            if m:
                current = m.group(1)
                try:
                    count = cn_to_int(m.group(2)) if m.group(2) else None
                except ValueError:
                    count = None
                    block["countErrors"].append(m.group(2))
                block["categories"][current] = {"count": count, "text": ""}
                # 同一行冒號後若還有名字（少見），也收進來
                rest = ln[m.end():]
                if rest.strip() and NAME_LINE.match(rest):
                    block["categories"][current]["text"] += rest + "\n"
                j += 1
                continue
            if not ln.strip():
                j += 1
                continue
            if current and NAME_LINE.match(ln):
                block["categories"][current]["text"] += ln + "\n"
                j += 1
                continue
            break  # 名單結束（遇到主席發言、程式碼框或其他段落）
        start = max(prev_end, off - LOOKBACK)
        block["context"] = text[start:off]
        blocks.append(block)
        prev_end = lines[j][0] if j < len(lines) else len(text)
        i = j
    return blocks


def _present_count(context):
    found = PRESENT.findall(context)
    if not found:
        return None
    try:
        return cn_to_int(found[-1])
    except ValueError:
        return None


def _motion_text(context):
    """表決前最後一句「贊成…者請按「贊成」」，當作這次表決在表決什麼。"""
    idx = context.rfind("者請按「贊成」")
    if idx < 0:
        return None
    start = max(context.rfind("。", 0, idx), context.rfind("\n", 0, idx)) + 1
    return re.sub(r"\s+", "", context[start:idx]) or None


MOTION_TYPES = [
    ("re-amendment", ("再修正動議",)),
    ("amendment", ("修正動議",)),
    ("reconsider", ("復議",)),
    ("direct-second-reading", ("逕付二讀", "逕付第二讀會")),
    ("agenda", ("議事日程", "程序委員會")),
    ("full", ("全案", "三讀", "第三讀會")),
]


def classify_motion(text):
    if not text:
        return "other"
    for kind, words in MOTION_TYPES:
        if any(w in text for w in words):
            return kind
    return "other"


def parse_votes(text, roster: Roster):
    """解析整段文字中的所有記名表決。roster 對到的是委員 id。"""
    out = []
    for n, block in enumerate(find_vote_blocks(text), start=1):
        ballots = {}
        names_by_cat = {}
        unknown = []
        ambiguous = []
        mismatch = []
        tally = {}
        for cat, data in block["categories"].items():
            names, unk = split_names(data["text"], roster)
            names_by_cat[cat] = names
            unknown += unk
            code = VOTE_CODE[cat]
            for name in names:
                ids = roster.lookup(name)
                if len(ids) == 1:
                    ballots[ids[0]] = code
                else:
                    ambiguous.append(name)
            key = {"贊成": "yes", "反對": "no", "棄權": "abstain"}[cat]
            tally[key] = data["count"]
            listed = len(names) + len(unk)
            if data["count"] is not None and data["count"] != len(names):
                mismatch.append({"category": cat, "stated": data["count"], "parsed": len(names),
                                 "unknownPieces": len(unk), "listed": listed})
        for key in ("yes", "no", "abstain"):
            tally.setdefault(key, 0)  # 公報沒列的類別就是 0 人
        tally["present"] = _present_count(block["context"])
        dup = sorted({n for cat in names_by_cat.values() for n in cat
                      if sum(n in c for c in names_by_cat.values()) > 1})
        quality = "ok"
        if unknown or ambiguous:
            quality = "unknown-names"
        if mismatch or block["countErrors"]:
            quality = "count-mismatch"
        motion = _motion_text(block["context"])
        out.append({
            "seq": n,
            "line": block["line"],
            "motion": motion,
            "motionType": classify_motion(motion),
            "tally": tally,
            "ballots": ballots,
            "names": names_by_cat,
            "parseQuality": quality,
            "issues": {k: v for k, v in {
                "unknownNames": unknown, "ambiguousNames": ambiguous,
                "countMismatch": mismatch, "duplicateNames": dup,
                "unreadableCounts": block["countErrors"]}.items() if v},
        })
    return out


__all__ = ["find_vote_blocks", "parse_votes", "classify_motion", "normalize", "Roster"]
