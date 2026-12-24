"""解析器單元測試：python3 -I legislative/pipeline/tests/test_parser.py"""

import json
import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))

from cnnum import cn_to_int  # noqa: E402
from names import Roster, normalize, split_names  # noqa: E402
from votes import classify_motion, meeting_id, parse_vote_time, parse_votes  # noqa: E402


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

    def test_results(self):
        self.assertEqual([v["result"] for v in self.votes], ["pass", "fail", "fail"])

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

    def test_missing_category_headers_split_by_counts(self):
        text = ("表決結果名單：\n會議名稱：立法院第11屆第6會期第7次會議\n"
                "表決結果：出席人數：3　　贊成人數：2　　反對人數：1　　棄權人數：0\n"
                "彭紹瑾　　陳振盛　　周清玉\n\n主席：散會。\n")
        vote = parse_votes(text, roster_3110())[0]
        self.assertEqual(vote["parseQuality"], "inferred-split")
        self.assertEqual(vote["ballots"], {"彭紹瑾": "Y", "陳振盛": "Y", "周清玉": "N"})

    def test_missing_yes_header_only(self):
        text = ("表決結果名單：\n表決結果：出席人數：3　　贊成人數：2　　反對人數：1　　棄權人數：0\n"
                "彭紹瑾　　陳振盛\n反對：\n周清玉\n棄權：\n\n主席：散會。\n")
        vote = parse_votes(text, roster_3110())[0]
        self.assertEqual(vote["parseQuality"], "inferred-split")
        self.assertEqual(vote["ballots"], {"彭紹瑾": "Y", "陳振盛": "Y", "周清玉": "N"})

    def test_category_without_stated_count(self):
        text = "表決結果名單：\n贊成：\n彭紹瑾　　陳振盛\n反對：\n周清玉\n棄權：\n\n主席：散會。\n"
        vote = parse_votes(text, roster_3110())[0]
        self.assertEqual(vote["tally"]["abstain"], 0)
        self.assertEqual(vote["tally"]["yes"], 2)
        self.assertEqual(vote["issues"].get("uncheckedCounts"), ["贊成", "反對"])

    def test_section_heading_after_list_is_not_a_name(self):
        text = "表決結果名單：\n同意者：2人\n彈紹瑾　　陳振盛\n討論事項\n一、本院委員某某等提案。\n"
        text = text.replace("彈紹瑾", "彭紹瑾")
        vote = parse_votes(text, roster_3110())[0]
        self.assertEqual(vote["parseQuality"], "ok", vote["issues"])

    def test_mention_without_list_is_not_a_vote(self):
        self.assertEqual(parse_votes("表決結果名單附後。\n主席：散會。\n", roster_3110()), [])

    def test_motion_types(self):
        self.assertEqual(classify_motion("贊成國民黨黨團再修正動議"), "re-amendment")
        self.assertEqual(classify_motion("贊成民進黨黨團修正動議"), "amendment")
        self.assertEqual(classify_motion("贊成本案逕付二讀"), "direct-second-reading")
        self.assertEqual(classify_motion("內政委員會　保留332 國民黨黨團提案"), "budget")
        self.assertEqual(classify_motion("變更議程(抽出動議) 國民黨黨團提議(4)"), "agenda")
        self.assertEqual(classify_motion(None), "other")


class ElectronicVoteFormat(unittest.TestCase):
    """第 11 屆公報的電子表決格式：名單前有會議名稱、表決時間、議題、人數，名單只寫「贊成：」。"""

    def setUp(self):
        r = Roster((n, n) for n in json.loads(fixture("roster_11.json")))
        self.votes = parse_votes(fixture("gazette_1159101_vote.txt"), r)

    def test_one_vote_with_metadata(self):
        self.assertEqual(len(self.votes), 1)
        v = self.votes[0]
        self.assertEqual(v["meeting"], "立法院第11屆第6會期第8次會議")
        self.assertEqual(meeting_id(v["meeting"]), "院會-11-6-8")
        self.assertEqual(v["time"], "2026-11-20T13:40:41")
        self.assertEqual(v["motion"], "議事日程草案報告事項 民進黨黨團提議")
        self.assertEqual(v["tally"], {"yes": 39, "no": 58, "abstain": 0, "present": 97})
        self.assertEqual(v["parseQuality"], "ok", v["issues"])
        self.assertEqual(v["result"], "fail")

    def test_aboriginal_names_with_romanization(self):
        ballots = self.votes[0]["ballots"]
        self.assertEqual(ballots.get("伍麗華Saidhai‧Tahovecahe"), "Y")
        self.assertEqual(ballots.get("鄭天財Sra Kacaw"), "N")
        self.assertEqual(ballots.get("范雲"), "Y")  # 公報寫「范　雲」
        self.assertEqual(ballots.get("高金素梅"), "N")

    def test_vote_time_and_meeting_parsing(self):
        self.assertEqual(parse_vote_time("中華民國115年1月2日 上午9時5分"), "2026-01-02T09:05:00")
        self.assertEqual(parse_vote_time("中華民國115年1月2日 下午12時5分1秒"), "2026-01-02T12:05:01")
        self.assertEqual(parse_vote_time("中華民國2026年11月6日 上午10時0分0秒"), "2026-11-06T10:00:00")
        self.assertEqual(meeting_id("立法院第11屆第3會期第1次臨時會第2次會議"), "臨時會-11-3-1-2")


class PaperBallots(unittest.TestCase):
    """議事錄裡的記名投票（覆議、人事同意權、彈劾）：「同意者：50人」這類類別，同一份名單有多位被提名人。"""

    def setUp(self):
        r = Roster((n, n) for n in json.loads(fixture("roster_11.json")))
        self.votes = parse_votes(fixture("minutes_ballots.txt"), r)

    def test_counts_and_types(self):
        got = [(v["tally"]["yes"], v["tally"]["no"], v["tally"]["abstain"], v["motionType"], v["parseQuality"])
               for v in self.votes]
        self.assertGreaterEqual(len(got), 4)
        self.assertEqual(got[0], (61, 51, 0, "ballot", "ok"))  # 總預算覆議：贊成維持原決議 61
        self.assertIn((50, 60, 1, "ballot", "ok"), got)       # 中選會副主委同意權：沈淑妃
        self.assertIn((56, 50, 0, "ballot", "ok"), got)       # 總統彈劾案

    def test_results_follow_the_resolution_not_the_tally(self):
        by_subject = {v["motion"]: v["result"] for v in self.votes}
        self.assertEqual(by_subject["中央選舉委員會委員並為副主任委員被提名人沈淑妃"], "fail")
        impeach = [r for s, r in by_subject.items() if "彈劾" in s]
        self.assertEqual(impeach, ["fail"])  # 56 票對 50 票，但未達三分之二
        self.assertEqual(self.votes[0]["result"], "pass")  # 原決議予以維持

    def test_nominee_is_the_subject(self):
        subjects = [v["motion"] for v in self.votes]
        self.assertTrue(any("被提名人沈淑妃" in (s or "") for s in subjects), subjects)
        self.assertTrue(any("被提名人蔡維哲" in (s or "") for s in subjects), subjects)

    def test_yes_means_keep_original_resolution(self):
        override = self.votes[0]
        self.assertEqual(override["ballots"].get("丁學忠"), "Y")
        self.assertEqual(override["ballots"].get("王世堅"), "N")



class OldRosterNames(unittest.TestCase):
    def test_fullwidth_dot_romanization_and_truncated_names(self):
        # 第 9 屆名冊用全形句點分隔族名拼音；公報把太長的名字截成「巴魕剌..」
        r = Roster([("a", "廖國棟Sufin．Siluko"), ("b", "高潞．以用．巴魕剌Kawlo．Iyun．Pacidal"), ("c", "王定宇")])
        names, unknown = split_names("王定宇　　廖國棟　　高潞‧以用‧巴魕剌..", r)
        self.assertEqual(unknown, [])
        self.assertEqual([r.lookup(n) for n in names], [["c"], ["a"], ["b"]])

    def test_name_written_only_in_romanization(self):
        # 第 9 屆公報有時只寫「Kolas Yotaka」；有漢字又有拼音的寫法也不能算兩次
        r = Roster([("k", "谷辣斯．尤達卡Kolas Yotaka"), ("s", "鄭天財Sra Kacaw"), ("c", "王定宇")])
        for text, want in [("王定宇　　Kolas Yotaka", [["c"], ["k"]]),
                           ("谷辣斯‧尤達卡Kolas Yotaka　王定宇", [["k"], ["c"]]),
                           ("鄭天財Sra Kacaw　王定宇", [["s"], ["c"]]),
                           ("鄭天財　王定宇", [["s"], ["c"]])]:
            names, unknown = split_names(text, r)
            self.assertEqual(unknown, [], text)
            self.assertEqual([r.lookup(n) for n in names], want, text)

if __name__ == "__main__":
    unittest.main()
