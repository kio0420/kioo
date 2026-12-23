"""中文數字轉整數（公報表決人數用）。

支援：零〇一二兩三四五六七八九十百千、全形與半形阿拉伯數字，以及混寫（例：1百零2）。
不認得的字元會丟 ValueError，讓呼叫端把該筆表決標成需要人工檢查。
"""

DIGITS = {"零": 0, "〇": 0, "○": 0, "一": 1, "二": 2, "兩": 2, "三": 3, "四": 4,
          "五": 5, "六": 6, "七": 7, "八": 8, "九": 9}
UNITS = {"十": 10, "百": 100, "千": 1000}
FULLWIDTH = str.maketrans("０１２３４５６７８９", "0123456789")


def cn_to_int(text: str) -> int:
    s = text.strip().translate(FULLWIDTH)
    if not s:
        raise ValueError("empty number")
    if s.isdigit():
        return int(s)
    total = 0
    current = None  # 目前尚未乘上單位的數字
    for ch in s:
        if ch.isdigit():
            current = (current or 0) * 10 + int(ch)
        elif ch in DIGITS:
            current = DIGITS[ch]
        elif ch in UNITS:
            # 「十」開頭（十五）表示一十
            total += (1 if current is None else current) * UNITS[ch]
            current = None
        else:
            raise ValueError(f"not a Chinese number: {text!r}")
    return total + (current or 0)
