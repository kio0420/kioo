"""從院會紀錄文字找出每一次記名表決，切出贊成／反對／棄權名單並驗證人數。

輸入是一段公報文字（LYAPI gazette_agenda 的處理後 TXT，或 g0v ly-gazette 的 Markdown）。
輸出每次表決一筆 dict，格式見規格書 §3.2（ballots 由呼叫端用委員 id 組）。
"""

import re

from cnnum import cn_to_int
from names import Roster, normalize, split_names

HEADER = "表決結果名單"
# 「一、贊成者：七十五人」（舊格式）或「贊成：」（第 11 屆的電子表決格式，人數另列）
CATEGORY = re.compile(r"^\s*(?:[一二三四]、)?\s*(贊成|反對|棄權)(?:者)?\s*[：:]\s*(?:([0-9０-９零〇○一二兩三四五六七八九十百千]+)\s*[人位]\s*)?")
# 記名投票（人事同意權、覆議、彈劾、不信任案，紙本投票）的類別：
# 「同意者：50人」「不同意者：60人」「無效票者：1人」「贊成彈劾案者：56人」
# 「贊成維持本院原決議，即反對覆議案者：61人」。以開頭的字決定代碼：同意／贊成＝Y，不同意／反對＝N，無效＝A
BALLOT_CATEGORY = re.compile(r"^\s*((?:不同意|同意|贊成|反對|無效票|棄權)[^：:\n]{0,40}?)者\s*[：:]\s*([0-9０-９]+)\s*人\s*$")
# 議事錄裡緊接在名單後的段落標題（「討論事項」「其他事項」），全是漢字，不能當成名字
SECTION_HEADING = re.compile(r"^\s*\S{2,10}事項\s*(?:[（(].*)?$")
NOMINEE = re.compile(r"被提名人\s*\S+$")
# 名單內容：漢字、間隔號、空白，以及原住民族名的羅馬拼音
NAME_LINE = re.compile(r"^[\u3400-\u9fff\uf900-\ufaffA-Za-z'’\-‧・·．\s\u3000]+$")
# 第 11 屆格式在名單前有幾行表決資訊
META = re.compile(r"^\s*(會議名稱|表決時間|表決議題|表決結果|表決型態)\s*[：:]\s*(.*)$")
META_COUNTS = {"出席人數": "present", "贊成人數": "yes", "反對人數": "no", "棄權人數": "abstain"}
PRESENT = re.compile(r"在場(?:出席)?委員\s*([0-9０-９零〇○一二兩三四五六七八九十百千]+)\s*[人位]")
VOTE_CODE = {"贊成": "Y", "反對": "N", "棄權": "A"}
LOOKBACK = 3000  # 往前找「在場委員 N 人」與動議說明的字數


def _lines_with_offsets(text):
    pos = 0
    for line in text.splitlines(keepends=True):
        yield pos, line.rstrip("\r\n")
        pos += len(line)


def _parse_meta(block, key, value):
    meta = block["meta"]
    if key == "表決結果":
        for label, k in META_COUNTS.items():
            m = re.search(label + r"\s*[：:]\s*([0-9０-９]+)", value)
            if m:
                meta.setdefault("counts", {})[k] = cn_to_int(m.group(1))
        return
    meta[key] = value.strip()


def _ballot_category(label):
    for prefix, cat in (("不同意", "反對"), ("同意", "贊成"), ("贊成", "贊成"), ("反對", "反對"),
                        ("無效", "棄權"), ("棄權", "棄權")):
        if label.startswith(prefix):
            return cat
    return None


def find_vote_blocks(text):
    """回傳原始表決區塊清單：{offset, line, meta, categories: {贊成: {count, text}}, context}。"""
    lines = list(_lines_with_offsets(text))
    blocks = []
    prev_end = 0  # 上一個名單結束的位置；「在場委員」只往回找到這裡，免得拿到上一次表決的數字
    i = 0
    nominee_starts = set()  # 同一份名單裡的下一位被提名人，當成新的一次投票
    while i < len(lines):
        off, line = lines[i]
        if HEADER not in line and i not in nominee_starts:
            i += 1
            continue
        block = {"offset": off, "line": i + 1, "meta": {}, "categories": {}, "countErrors": [],
                 "ballot": "記名投票" in line}
        if i in nominee_starts:
            block["meta"]["表決議題"] = line.strip()
            block["ballot"] = True
        j = i + 1
        current = None
        last_meta = None
        while j < len(lines):
            _, ln = lines[j]
            bm = BALLOT_CATEGORY.match(ln)
            if bm and _ballot_category(bm.group(1)):
                current = _ballot_category(bm.group(1))
                block["categories"][current] = {"count": cn_to_int(bm.group(2)), "text": "",
                                                "label": bm.group(1).strip()}
                block["ballot"] = True
                j += 1
                continue
            if NOMINEE.search(ln.strip()):
                if current is None:
                    block["meta"]["表決議題"] = ln.strip()
                    block["ballot"] = True
                    j += 1
                    continue
                nominee_starts.add(j)
                break
            m = CATEGORY.match(ln)
            if m:
                current = m.group(1)
                count = None
                if m.group(2):
                    try:
                        count = cn_to_int(m.group(2))
                    except ValueError:
                        block["countErrors"].append(m.group(2))
                block["categories"][current] = {"count": count, "text": ""}
                rest = ln[m.end():]
                if rest.strip() and NAME_LINE.match(rest):
                    block["categories"][current]["text"] += rest + "\n"
                j += 1
                continue
            if not ln.strip():
                j += 1
                continue
            if current is None:
                mm = META.match(ln)
                if mm:
                    last_meta = mm.group(1)
                    _parse_meta(block, last_meta, mm.group(2))
                    # 同一行可能有兩個欄位：「會議名稱：…　　表決型態：記名表決」
                    for extra in re.finditer(r"[\u3000\s]{2,}(表決型態)\s*[：:]\s*(\S+)", ln):
                        block["meta"][extra.group(1)] = extra.group(2)
                    if last_meta == "會議名稱":
                        block["meta"]["會議名稱"] = re.split(r"[\u3000\s]{2,}", block["meta"]["會議名稱"])[0]
                    j += 1
                    continue
                if last_meta == "表決議題" and ln.startswith(("\u3000", " ")):
                    block["meta"]["表決議題"] = (block["meta"].get("表決議題", "") + " " + ln.strip()).strip()
                    j += 1
                    continue
            if current is None and block["meta"].get("counts") and NAME_LINE.match(ln):
                # 少數文件漏了「贊成：」等標題，名單直接接在人數後面（交給 parse_votes 依人數切）
                current = "_unlabeled"
                block["categories"][current] = {"count": None, "text": ""}
            if current and NAME_LINE.match(ln) and not SECTION_HEADING.match(ln):
                block["categories"][current]["text"] += ln + "\n"
                j += 1
                continue
            break  # 名單結束（遇到主席發言、程式碼框或其他段落）
        # 人數只寫在表決資訊行的格式：補進各類別
        counts = block["meta"].get("counts", {})
        for cat, key in (("贊成", "yes"), ("反對", "no"), ("棄權", "abstain")):
            if key in counts:
                block["categories"].setdefault(cat, {"count": None, "text": ""})
                if block["categories"][cat]["count"] is None:
                    block["categories"][cat]["count"] = counts[key]
        start = max(prev_end, off - LOOKBACK)
        block["context"] = text[start:off]
        blocks.append(block)
        prev_end = lines[j][0] if j < len(lines) else len(text)
        i = j
    return blocks


def parse_vote_time(s):
    """「中華民國115年11月20日 下午1時40分41秒」→ 2026-11-20T13:40:41"""
    if not s:
        return None
    m = re.search(r"(\d+)年(\d+)月(\d+)日\s*(上午|下午|中午)?\s*(\d+)時(\d+)分(?:(\d+)秒)?", s)
    if not m:
        return None
    y, mo, d = int(m.group(1)), int(m.group(2)), int(m.group(3))
    if y < 1911:  # 民國年；少數文件直接寫西元年
        y += 1911
    h = int(m.group(5))
    if m.group(4) == "下午" and h < 12:
        h += 12
    return f"{y:04d}-{mo:02d}-{d:02d}T{h:02d}:{int(m.group(6)):02d}:{int(m.group(7) or 0):02d}"


def meeting_id(name):
    """「立法院第11屆第6會期第8次會議」→ 院會-11-6-8；臨時會另標。"""
    if not name:
        return None
    m = re.search(r"第(\d+)屆第(\d+)會期第(\d+)次臨時會第(\d+)次會議", name)
    if m:
        return f"臨時會-{m.group(1)}-{m.group(2)}-{m.group(3)}-{m.group(4)}"
    m = re.search(r"第(\d+)屆第(\d+)會期第(\d+)次會議", name)
    if m:
        return f"院會-{m.group(1)}-{m.group(2)}-{m.group(3)}"
    return None


def result_of(context, tally):
    """主席宣布的結果（「贊成者多數……通過」「贊成者少數，不通過」），找不到才用票數比。"""
    tail = context[-300:]
    i = tail.rfind("報告表決結果")
    if i >= 0:
        stmt = tail[i:]
        if "不通過" in stmt or "贊成者少數" in stmt:
            return "fail"
        if "通過" in stmt or "贊成者多數" in stmt:
            return "pass"
    if tally.get("yes") is not None and tally.get("no") is not None:
        return "pass" if tally["yes"] > tally["no"] else "fail"
    return None


def _ballot_subject(context):
    """記名投票的議題：表決前最後一個「一、本院……案」或「(二)……案」段落的開頭。"""
    found = re.findall(r"(?m)^\s*(?:[一二三四五六七八九十]+、|[（(][一二三四五六七八九十]+[)）])\s*(.+)$", context)
    found = [f for f in found if "案" in f and not f.startswith(("決議", "決定"))]
    if not found:
        return None
    s = re.sub(r"\s+", "", found[-1])
    s = re.sub(r"，?贊成維持本院原決議者.*$", "", s).rstrip("。")
    return s if len(s) <= 120 else s[:118] + "…"


def ballot_result(context, motion):
    """記名投票的結果看「決議：」的文字（門檻是全體委員過半或三分之二，不能只比票數）。"""
    i = context.rfind("決議：")
    if i < 0:
        return None
    decision = context[i: context.find("投票表決結果", i) if context.find("投票表決結果", i) > 0 else len(context)]
    m = re.search(r"被提名人\s*(\S+)$", motion or "")
    if m:
        name = m.group(1)
        for sentence in re.split(r"[。；]", decision):
            if name in sentence:
                if "未獲得" in sentence or "不同意" in sentence:
                    return "fail"
                if "獲得" in sentence or "同意" in sentence:
                    return "pass"
        return None
    if re.search(r"未達|不通過|未獲得|不予維持", decision):
        return "fail"
    if re.search(r"予以維持|通過|獲得", decision):
        return "pass"
    return None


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
    ("full", ("全案", "三讀", "第三讀會")),
    ("budget", ("保留", "預算案", "預算")),  # 總預算案審查時對保留案、各黨團提案的表決
    ("agenda", ("議事日程", "程序委員會", "變更議程", "改交", "報告事項", "討論事項", "增列")),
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
    blocks = [b for b in find_vote_blocks(text) if b["categories"] or b["meta"]]
    last_ballot_context = ""
    # 沒有任何名單或表決資訊的「表決結果名單」只是內文提到（例：目錄、附件說明），不算一次表決
    for n, block in enumerate(blocks, start=1):
        ballots = {}
        names_by_cat = {}
        unknown = []
        ambiguous = []
        mismatch = []
        unchecked = []
        tally = {}
        inferred = False
        cats = dict(block["categories"])
        if "_unlabeled" in cats:
            # 漏了類別標題的名單（整個漏掉，或只漏了「贊成：」）：照公報固定順序（贊成、反對、棄權），
            # 把名單依各類人數分給沒有名字的類別，標成需人工檢查
            names, unk = split_names(cats.pop("_unlabeled")["text"], roster)
            counts = block["meta"].get("counts", {})
            empty = [c for c in ("贊成", "反對", "棄權")
                     if not (cats.get(c) and cats[c].get("text", "").strip())]
            want = {"贊成": counts.get("yes") or 0, "反對": counts.get("no") or 0, "棄權": counts.get("abstain") or 0}
            take = [c for c in empty if want[c]]
            if not unk and take and sum(want[c] for c in take) == len(names):
                start = 0
                for c in take:
                    cats[c] = {"count": want[c], "names": names[start:start + want[c]]}
                    start += want[c]
                inferred = True
            else:
                unknown += unk
                mismatch.append({"category": "無標題", "stated": sum(want[c] for c in empty), "parsed": len(names)})
        for cat, data in cats.items():
            if "names" in data:
                names, unk = data["names"], []
            else:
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
            tally[key] = data["count"] if data["count"] is not None else len(names)
            if data["count"] is None and names:
                unchecked.append(cat)  # 公報沒寫這類的人數，無法交叉驗證
            listed = len(names) + len(unk)
            if data["count"] is not None and data["count"] != len(names):
                mismatch.append({"category": cat, "stated": data["count"], "parsed": len(names),
                                 "unknownPieces": len(unk), "listed": listed})
        for key in ("yes", "no", "abstain"):
            tally.setdefault(key, 0)  # 公報沒列的類別就是 0 人
        tally["present"] = block["meta"].get("counts", {}).get("present")
        if tally["present"] is None:
            tally["present"] = _present_count(block["context"])
        dup = sorted({n for cat in names_by_cat.values() for n in cat
                      if sum(n in c for c in names_by_cat.values()) > 1})
        quality = "ok"
        if unknown or ambiguous:
            quality = "unknown-names"
        if inferred:
            quality = "inferred-split"
        if mismatch or block["countErrors"]:
            quality = "count-mismatch"
        if block.get("ballot") and "決議：" in block["context"]:
            last_ballot_context = block["context"]
        motion = block["meta"].get("表決議題") or _motion_text(block["context"])
        if not motion and block.get("ballot"):
            motion = _ballot_subject(block["context"])
        out.append({
            "seq": n,
            "line": block["line"],
            "offset": block["offset"],
            "meeting": block["meta"].get("會議名稱"),
            "time": parse_vote_time(block["meta"].get("表決時間")),
            "motion": motion,
            "motionType": "ballot" if block.get("ballot") else classify_motion(motion),
            "result": (ballot_result(block["context"] if "決議：" in block["context"] else last_ballot_context, motion)
                       if block.get("ballot") else None) or result_of(block["context"], tally),
            "tally": tally,
            "ballots": ballots,
            "names": names_by_cat,
            "parseQuality": quality,
            "issues": {k: v for k, v in {
                "unknownNames": unknown, "ambiguousNames": ambiguous,
                "countMismatch": mismatch, "duplicateNames": dup,
                "unreadableCounts": block["countErrors"], "uncheckedCounts": unchecked,
                "noCategoryHeaders": inferred}.items() if v},
        })
    return out


__all__ = ["find_vote_blocks", "parse_votes", "classify_motion", "meeting_id", "parse_vote_time", "normalize", "Roster"]
