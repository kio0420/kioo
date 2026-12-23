"""解析器單元測試：python3 -I legislative/pipeline/tests/test_parser.py"""

import json
import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))

from cnnum import cn_to_int  # noqa: E402
from names import Roster, normalize, split_names  # noqa: E402
from votes import classify_motion, parse_votes  # noqa: E402


def fixture(name):
    with open(os.path.join(HERE, "fixtures", name), encoding="utf-8") as f:
        return f.read()


def roster_3110():
    return Roster((n, n) for n in json.loads(fixture("roster_3110.json")))


class ChineseNumbers(unittest.TestCase):
    def test_values(self):
        cases = {"七十五": 75, "四": 4, "十": 10, "十五": 15, "一百七十": 170, "一百七十一": 171,
                 "一百零二": 102, "一百一十三": 113, "八十八": 88, "0": 0, "１１３": 113, "兩百": 200}
        for text, value in cases.items():
            self.assertEqual(cn_to_int(text), value, text)

    def test_rejects_garbage(self):
        with self.assertRaises(ValueError):
            cn_to_int("七十X")


class NameSplitting(unittest.TestCase):
    def setUp(self):
        self.r = roster_3110()

    def test_glued_names(self):
        names, unknown = split_names("彭紹瑾　陳振盛　李文忠鍾紹和　周清玉", self.r)
        self.assertEqual(names, ["彭紹瑾", "陳振盛", "李文忠", "鍾紹和", "周清玉"])
        self.assertEqual(unknown, [])

    def test_padded_two_char_name(self):
        names, _ = split_names("簡錫堦王　拓　陳昭南", self.r)
        self.assertEqual(names, ["簡錫堦", "王拓", "陳昭南"])

    def test_aboriginal_name_and_wide_gap(self):
        names, _ = split_names("巴燕・達魯　　　陳其邁顏錦福", self.r)
        self.assertEqual(names, ["巴燕‧達魯", "陳其邁", "顏錦福"])

    def test_names_split_by_line_break(self):
        names, _ = split_names("蔡\n豪侯惠仙", self.r)
        self.assertEqual(names, ["蔡豪", "侯惠仙"])

    def test_unknown_name_is_reported(self):
        names, unknown = split_names("彭紹瑾　某甲乙　陳振盛", self.r)
        self.assertEqual(names, ["彭紹瑾", "陳振盛"])
        self.assertEqual(unknown, ["某甲乙"])

    def test_alias_maps_to_same_id(self):
        r = Roster([("L11-001", ["阿美族名", "漢名"])])
        self.assertEqual(r.lookup("漢名"), ["L11-001"])
        self.assertEqual(r.lookup("阿美族名"), ["L11-001"])

    def test_normalize(self):
        self.assertEqual(normalize("巴燕·達魯 "), "巴燕‧達魯")


class VoteBlocks(unittest.TestCase):
    def setUp(self):
        self.votes = parse_votes(fixture("gazette_3110_excerpt.md"), roster_3110())

    def test_finds_three_votes(self):
        self.assertEqual(len(self.votes), 3)

    def test_counts_match_lists(self):
        expected = [(75, 74, 4), (82, 88, 0), (83, 88, 0)]
        for vote, (y, n, a) in zip(self.votes, expected):
            t = vote["tally"]
            self.assertEqual((t["yes"], t["no"], t["abstain"]), (y, n, a))
            self.assertEqual(vote["parseQuality"], "ok", vote["issues"])
            codes = list(vote["ballots"].values())
            self.assertEqual((codes.count("Y"), codes.count("N"), codes.count("A")), (y, n, a))

    def test_present_count_belongs_to_its_own_vote(self):
        self.assertIsNone(self.votes[0]["tally"]["present"])
        self.assertEqual(self.votes[1]["tally"]["present"], 170)
        self.assertEqual(self.votes[2]["tally"]["present"], 171)

    def test_glitches_g0v_got_wrong(self):
        # g0v 的 JSON 在這三次表決裡把「蔡豪」切成「蔡」「豪侯惠仙」、把「王　拓」黏到前一人
        second = self.votes[1]["ballots"]
        self.assertEqual(second.get("蔡豪"), "N")
        self.assertEqual(second.get("侯惠仙"), "N")
        self.assertEqual(second.get("王拓"), "Y")
        self.assertEqual(second.get("張川田"), "Y")

    def test_count_mismatch_is_flagged(self):
        text = "表決結果名單：\n一、贊成者：三人\n彭紹瑾　陳振盛\n二、反對者：0人\n主席：散會。\n"
        vote = parse_votes(text, roster_3110())[0]
        self.assertEqual(vote["parseQuality"], "count-mismatch")

    def test_motion_types(self):
        self.assertEqual(classify_motion("贊成國民黨黨團再修正動議"), "re-amendment")
        self.assertEqual(classify_motion("贊成民進黨黨團修正動議"), "amendment")
        self.assertEqual(classify_motion("贊成本案逕付二讀"), "direct-second-reading")
        self.assertEqual(classify_motion(None), "other")


if __name__ == "__main__":
    unittest.main()
