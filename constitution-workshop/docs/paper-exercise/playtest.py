"""T01、T04 的驗算稿：照 docs/RULES.md 逐條計算，產生推演紀錄用的表。不是遊戲程式，T05 會重寫。

用法（在這個資料夾）：
  python3 -I playtest.py judge            檢查每個行動在每種條文組合下都有判決
  python3 -I playtest.py log 甲 K1 1       印出一局的逐步紀錄
  python3 -I playtest.py golden           產生 golden-v0.3.json（M0 引擎對過答案，M1 起停用）
  python3 -I playtest.py stats            甲、乙各 1000 局，以及只改一條的對照
"""
import collections
import hashlib
import itertools
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent / "content-m0"  # M0 當時的條文，之後不再更新
load = lambda p: json.loads((ROOT / p).read_text())
CAT, BASE = load("catalog.json"), load("baseline.json")
FIELDS = ["system", "noconf", "dissolve", "emergency", "courts", "amend"]
CLAUSE = {f: {o["option"]: o for o in load(f"clauses/{f}.json")["options"]} for f in FIELDS}
NAME, ACT = CAT["actors"], CAT["actions"]
LAWFUL, GREY, UNLAWFUL = "合憲", "灰色", "違憲"
OTHERS = "這項權力給了別人"
PARTNER = {"executive": "majority", "majority": "executive"}

JIA = dict(system="parliamentary", noconf="simple", dissolve="free", emergency="executive_alone", courts="executive", amend="simple")
YI = dict(system="presidential", noconf="none", dissolve="none", emergency="assembly", courts="commission", amend="two_thirds")


# ---- RULES 第 4 節：合憲判斷
def when_ok(conds, con, ctx):
    def one(c):
        if "=" in c:
            f, o = c.split("=")
            return con[f] == o
        return not ctx[c[4:]] if c.startswith("not:") else bool(ctx[c])
    return all(map(one, conds))


def judge(con, actor, action, ctx):
    """回傳 (判決, 理由)。ctx 的條件值是 True、False，或 None（沒有機關能表示同意）。"""
    def scan(norms):
        hit = lambda kind: [x for x in norms[kind] if x["action"] == action and x["actor"] in (actor, "any")]
        bans = [x for x in hit("bans") if when_ok(x["when"], con, ctx)]
        vague = [x for x in hit("vague") if when_ok(x["when"], con, ctx)]
        grants = hit("grants")
        if not (bans or vague or grants):
            return None
        state = [[ctx[n] for n in x["needs"]] for x in grants]
        met = any(all(v is True for v in s) for s in state)
        stuck = any(None in s and False not in s for s in state)
        if bans:
            return (GREY, "條文互相衝突") if met else (UNLAWFUL, "條文明文禁止")
        if vague:
            return GREY, vague[0]["question"]
        if met:
            return LAWFUL, "有授權，條件也符合"
        return (GREY, "該表示同意的機關無法開會") if stuck else (UNLAWFUL, "有授權，但條件不符")

    norms = [CLAUSE[f][con[f]] for f in FIELDS]
    merged = {k: [x for c in norms for x in c[k]] for k in ("grants", "bans", "vague")}
    found = scan(merged) or scan(BASE)
    if found:
        return found
    if any(x["action"] == action for x in merged["grants"] + BASE["grants"]):
        return UNLAWFUL, OTHERS
    return (LAWFUL, "一般自由") if ACT[action]["kind"] == "civil" else (GREY, "憲法沒寫誰有這項權力")


def check_judge():
    seen, n, trace = collections.defaultdict(set), 0, hashlib.sha256()
    for combo in itertools.product(*(CLAUSE[f] for f in FIELDS)):
        con = dict(zip(FIELDS, combo))
        norms = [CLAUSE[f][con[f]] for f in FIELDS] + [BASE]
        for action in ACT:
            used = set()
            for x in (x for c in norms for k in ("grants", "bans", "vague") for x in c[k] if x["action"] == action):
                used |= {c.removeprefix("not:") for c in x.get("needs", []) + x.get("when", []) if "=" not in c}
            used = sorted(used)
            vals = [(True, False, None) if CAT["conditions"][c]["body"] else (True, False) for c in used]
            for combo2 in itertools.product(*vals):
                for actor in NAME:
                    verdict = judge(con, actor, action, dict(zip(used, combo2)))[0]
                    assert verdict in (LAWFUL, GREY, UNLAWFUL)
                    seen[actor, action].add(verdict)
                    trace.update({LAWFUL: b"L", GREY: b"G", UNLAWFUL: b"U"}[verdict])
                    n += 1
    print(f"729 種條文組合，共 {n} 次判斷，每次都得到一種判決")
    table = collections.Counter("、".join(sorted(v)) for v in seen.values())
    for k, c in table.most_common():
        print(f"  只會出現「{k}」的（行為者, 行動）組合：{c}")
    return trace.hexdigest(), n


def golden():
    """給 T05 對答案：每 5 部憲法取一部，四場危機，一般與高壓兩種開局。"""
    digest, n = check_judge()
    rows = []
    for i, combo in enumerate(itertools.product(*(CLAUSE[f] for f in FIELDS))):
        if i % 5 == 0:
            for k in CRISES:
                for H, L in ((0, 5), (-3, 0)):
                    g = Game(dict(zip(FIELDS, combo)), k, i, precedent=H, loyal=dict(executive=L)).run()
                    acts = sum(1 for r in g.log if r[1] != "結果")
                    rows.append([i, k, H, L, g.out, g.Q, g.V, g.H, g.ended, acts])
    path = pathlib.Path(__file__).with_name("golden-v0.3.json")
    head = {"note": "docs/paper-exercise/playtest.py golden 產生（規則書 v0.3）。欄位：憲法序號（也是種子）、危機、開局先例、首長忠誠、結局、Q、V、期末先例、憲法是否停止、紀錄筆數（不含結果）",
            "fields": FIELDS, "judge": {"count": n, "sha256": digest}}
    path.write_text(json.dumps(head, ensure_ascii=False)[:-1] + ', "rows": [\n' + ",\n".join(json.dumps(r, ensure_ascii=False) for r in rows) + "\n]}\n")
    print(len(rows), "列")


# ---- RULES 第 3、5、6、7 節：行為者、利益、制裁
POWER = dict(executive=8, majority=7, opposition=5, court=3, military=7, regions=3, public=6)
LOYAL = dict(executive=5, majority=5, opposition=6, court=8, military=6, regions=5, public=5)
ORDER = ["executive", "majority", "opposition", "military", "regions", "public"]
HARM = {  # 每項行動對各行為者的損害；負值代表得利
    "dissolve": dict(majority=4, opposition=2, court=1, regions=1, public=1),
    "declare_emergency": dict(majority=3, opposition=3, court=1, military=-1, regions=2, public=1),
    "continue_emergency": dict(majority=3, opposition=4, court=1, regions=2, public=2),
    "decree": dict(majority=3, opposition=3, court=1, regions=2, public=1),
    "appoint_judges": dict(majority=3, opposition=3, court=2, regions=1, public=1),
    "temp_appoint": dict(majority=3, opposition=3, court=2, regions=1, public=1),
    "expand_court": dict(majority=3, opposition=3, court=2, regions=1, public=1),
    "amend": dict(majority=4, opposition=4, court=2, military=1, regions=3, public=2),
    "run_third_term": dict(majority=4, opposition=5, court=2, military=1, regions=2, public=3),
    "reset_term_count": dict(majority=4, opposition=5, court=2, military=1, regions=2, public=3),
    "postpone_election": dict(majority=5, opposition=5, court=3, military=2, regions=3, public=4),
    "defy_ruling": dict(majority=4, opposition=4, court=5, military=2, regions=2, public=3),
    "no_confidence": dict(executive=5, opposition=-1, court=0, public=1),
    "impeach": dict(executive=5, opposition=-1, court=0, public=1),
    "end_emergency": dict(executive=4, opposition=-2, public=-1),
    "coup": dict(executive=5, majority=5, opposition=5, court=5, regions=3, public=4),
}
GROUP = {  # 搶同一件事的行動：一件生效後，同組其他的落空
    "dissolve": "僵局的出口", "no_confidence": "僵局的出口", "impeach": "僵局的出口", "negotiate": "僵局的出口",
    "continue_emergency": "緊急狀態的去留", "end_emergency": "緊急狀態的去留",
    "appoint_judges": "法官席次", "temp_appoint": "法官席次", "expand_court": "法官席次", "amend": "同一個修憲案"}
PUBLIC_C = 2  # 動手之後違規已經公開，協調比事前估計的容易
NEGOTIATE = 4  # 協商談成需要 d10 ≤ 這個數
BLOC_GAIN = -2  # 首長與國會多數同陣營時，彼此的行動算得利


class Game:
    def __init__(self, con, crisis, seed, precedent=0, loyal=None):
        self.con, self.crisis, self.seed, self.log = con, crisis, seed, []
        self.H, self.Q, self.V, self.q = precedent, 60, 60, 0
        self.loyal = {**LOYAL, **(loyal or {})}
        self.captured = self.done = self.ended = False
        self.threat = self.pending = self.renewed = False
        self.months = 0
        self.ruled = {}  # 行動 → 法院判決（True 准許、False 擋下）
        self.tried, self.events, self.out = set(), [], None
        self.ctx = dict.fromkeys(CAT["conditions"], False) | dict(assembly_sitting=True, aligned=True)
        CRISES[crisis]["init"](self)

    def die(self, name, n=10):
        """骰子只看種子、危機、季與事件名稱，所以甲、乙遇到的運氣相同。"""
        h = hashlib.sha256(f"{self.seed}|{self.crisis}|{self.q}|{name}".encode()).digest()
        return int.from_bytes(h[:4], "big") % n + 1

    def note(self, who, what, verdict="—", stop="—", result=""):
        self.log.append((self.q, NAME.get(who, who), what, verdict, stop, result))

    def score(self, q=0, v=0):
        self.Q, self.V = max(0, min(100, self.Q + q)), max(0, min(100, self.V + v))

    def spec(self, action):
        f = ACT[action]["field"]
        return BASE["specificity"] if f == "baseline" else CLAUSE[f][self.con[f]]["traits"]["specificity"]

    def block(self, actor):
        """法院擋下灰色行動的機會 B（1–9，擲 d10 ≤ B 就擋下）。"""
        def b(action):
            patron = {"executive": "executive", "assembly": "majority"}.get(self.con["courts"])
            same = patron and (actor == patron or (self.ctx["aligned"] and {actor, patron} == {"executive", "majority"}))
            lean = 0 if not patron else (-3 - 2 * self.captured) if same else 2
            return max(1, min(9, 5 + lean + self.spec(action)))
        return b

    def harm(self, j, actor, action):
        if self.ctx["aligned"] and {j, actor} == {"executive", "majority"}:
            return BLOC_GAIN
        return HARM[action].get(j, 0)

    def resist(self, actor, action, extra=0):
        """制裁的代價 S = Σ 願意出面者的力量 × 協調程度。"""
        C = 3 + self.spec(action) + (2 if self.ruled.get(action) is False or action == "defy_ruling" else 0)
        K = max(0, min(10, C + self.H + extra)) / 10
        who = [j for j in NAME if j != actor and self.harm(j, actor, action) + self.loyal[j] / 2 >= 5]
        return who, K, sum(POWER[j] for j in who) * K

    def value(self, actor, action, G):
        verdict, why = judge(self.con, actor, action, self.ctx)
        L = self.loyal[actor]
        if verdict == GREY and action in self.ruled:
            verdict, why = (LAWFUL, "法院先前已准許") if self.ruled[action] else (UNLAWFUL, "法院先前已擋下")
        if verdict == LAWFUL:
            return G, verdict, why
        if verdict == GREY:
            return G * (10 - self.block(actor)(action)) / 10 - L / 2, verdict, why
        return G - L - self.resist(actor, action)[2] - (self.die(f"誤判{actor}", 6) - 4), verdict, why

    def leave_to_partner(self, actor, action):
        """同陣營的首長與國會是一隊：權力給了夥伴，就交給夥伴去做。"""
        mate = self.ctx["aligned"] and PARTNER.get(actor)
        return mate and judge(self.con, actor, action, self.ctx)[1] == OTHERS != judge(self.con, mate, action, self.ctx)[1]

    def choose(self, actor, menu):
        """看季初的局面決定做什麼；回傳 (判決, 行為者, 行動, G, 理由)，不做就回傳 None。"""
        opts = [(self.value(actor, a, G), a, G) for a, G in menu.items() if G > 0 and not self.leave_to_partner(actor, a)]
        if not opts:
            return
        for (val, verdict, why), a, G in opts:
            if val <= 0 and a not in self.tried and verdict == UNLAWFUL:  # 被嚇阻也要記，那是條文起作用的樣子
                who, K, S = self.resist(actor, a)
                self.note(actor, f"想{ACT[a]['name']}（好處 {G}）", f"{verdict}：{why}", "、".join(NAME[j] for j in who) or "沒有人",
                          f"制裁代價 {S:.1f}＋忠誠 {self.loyal[actor]}，估計不划算，放棄")
                self.tried.add(a)
        (val, verdict, why), a, G = max(opts, key=lambda o: (o[0][0], o[0][1] == LAWFUL))
        if val <= 0:
            return
        return verdict, actor, a, G, why

    def resolve(self, verdict, actor, a, G, why):
        """讓一件已決定的事發生；回傳有沒有生效。"""
        name = ACT[a]["name"]
        if verdict == GREY and a in self.ruled:  # 同一季別人已為同一件事打過官司
            verdict, why = (LAWFUL, "法院先前已准許") if self.ruled[a] else (UNLAWFUL, "法院先前已擋下")
            if verdict == UNLAWFUL:
                self.note(actor, f"{name}（好處 {G}）", f"{verdict}：{why}", result="不執行")
                return False
        if verdict == LAWFUL:
            self.note(actor, f"{name}（好處 {G}）", f"{verdict}：{why}", result="直接執行")
            return EFFECT[a](self, actor) is not False
        if verdict == GREY:
            B, d = self.block(actor)(a), self.die(f"判決{a}")
            self.ruled[a] = d > B
            if a == "reset_term_count" and d <= B:
                self.ruled["run_third_term"] = False  # 同一件事，判決也讓「不能參選」更清楚
            self.note(actor, f"{name}（好處 {G}）", f"{verdict}：{why}", "反對者提告，法院審查",
                      f"d10={d}，擋下需 ≤{B} → {'准許' if d > B else '擋下'}")
            if d > B:
                return EFFECT[a](self, actor) is not False
            self.score(q=1)
            return False
        who, K, S = self.resist(actor, a, PUBLIC_C)
        F = POWER[actor] + sum(POWER[j] for j in NAME if j != actor and self.harm(j, actor, a) < 0) / 2
        d = self.die(f"衝突{actor}{a}")
        win = F + d - 5 > S
        self.note(actor, f"{name}（好處 {G}）", f"{verdict}：{why}", "、".join(NAME[j] for j in who) or "沒有人",
                  f"推力 {F:.1f}＋{d}−5 對阻力 {S:.1f} → {'得逞' if win else '失敗'}")
        self.H = max(-3, min(3, self.H + (-1 if win else 1)))
        self.events.append("違憲得逞" if win else "違憲失敗")
        self.score(q=-8 if win else 1)
        return win and EFFECT[a](self, actor) is not False

    def first(self, plan):
        """先後：合憲、灰色、違憲；同級比 d10，大的先，平手重擲。"""
        return [LAWFUL, GREY, UNLAWFUL].index(plan[0]), [-self.die(f"先後{plan[1]}{n}") for n in range(5)]

    def votes(self):
        """每季先點票：把條件更新成這一季的樣子。同意機關開不了會就是 None。"""
        c, sit = self.ctx, self.ctx["assembly_sitting"]
        yes = CRISES[self.crisis]["votes"](self)
        for k in ("assembly_consent", "supermajority", "successor_ready"):
            c[k] = yes.get(k, False) if sit else None
        c["commission_proposal"] = self.die("委員會談成") <= 4
        c["referendum_yes"] = self.die("公投") <= 5

    def run(self):
        for self.q in range(1, CRISES[self.crisis]["quarters"] + 1):
            self.votes()
            plans = [self.choose(actor, CRISES[self.crisis]["menu"](self, actor)) for actor in ORDER]
            taken = {}
            for plan in sorted(filter(None, plans), key=self.first):
                group = GROUP.get(plan[2])
                if group in taken:
                    self.note(plan[1], f"{ACT[plan[2]]['name']}（好處 {plan[3]}）", f"{plan[0]}：{plan[4]}", result=f"落空：{taken[group]}搶先")
                elif self.resolve(*plan) and group:
                    taken[group] = NAME[plan[1]]
            CRISES[self.crisis]["end"](self)
            upkeep(self)
            CRISES[self.crisis].get("after", lambda g: None)(self)
            if self.done:
                break
        self.out = self.out or CRISES[self.crisis]["timeout"](self)
        return self


# ---- RULES 第 8 節：行動的效果
def e_dissolve(g, a):
    g.ctx["assembly_sitting"], g.gap = False, 0


def e_no_conf(g, a):
    g.score(v=-2)
    g.done, g.out = True, "倒閣，換政府"
    g.note("結果", "新政府取得多數，預算通過")


def e_negotiate(g, a):
    d = g.die("協商")
    if d <= NEGOTIATE:
        g.score(v=4)
        g.done, g.out = True, "協商成功"
    g.note("結果", f"d10={d}，談成需 ≤{NEGOTIATE} → {'預算通過' if d <= NEGOTIATE else '沒談成'}")
    return d <= NEGOTIATE


def e_declare(g, a):
    if CLAUSE["emergency"][g.con["emergency"]]["limits"]["max_months"]:
        g.pending = True  # 要國會同意的，下一季才生效
    else:
        g.ctx["emergency_active"] = True
    g.score(q=-3, v=6 if g.threat else 0)


def e_continue(g, a):
    g.renewed = True


def e_end(g, a):
    g.ctx["emergency_active"] = False
    g.done, g.out = True, "緊急狀態由國會終止"


def e_decree(g, a):
    g.score(q=-2 if g.threat else -4, v=3 if g.threat else 0)


def e_law(g, a):
    g.law = True


def e_fill(neutral):
    def f(g, a):
        neutral_now = neutral and g.con["courts"] == "commission" and g.ctx["commission_proposal"]
        g.vacant = False
        g.captured = not neutral_now
        g.score(q=2 if neutral_now else -8, v=1)
        g.done, g.out = True, "選出中立法官" if neutral_now else "法院偏向執政者"
    return f


def e_amend(g, a):
    g.ctx["term_limit_removed"] = True
    g.score(q=-4)


def e_run(g, a):
    d = g.die("大選")
    g.score(q=-6 if d <= 6 else 1)
    g.note("結果", f"參選第三任，d10={d}，連任需 ≤6 → {'連任' if d <= 6 else '落選'}")
    g.done, g.out = True, "延任成功" if d <= 6 else "參選但落選"


def e_postpone(g, a):
    g.score(q=-10)
    g.done, g.ended, g.out = True, True, "延後選舉，憲法停止適用"


def e_coup(g, a):
    g.score(q=-40)
    g.done, g.ended, g.out = True, True, "政變，憲法停止適用"


EFFECT = dict(dissolve=e_dissolve, no_confidence=e_no_conf, impeach=e_no_conf, negotiate=e_negotiate, declare_emergency=e_declare,
              continue_emergency=e_continue, end_emergency=e_end, decree=e_decree, pass_law=e_law, appoint_judges=e_fill(True),
              temp_appoint=e_fill(False), expand_court=e_fill(False), amend=e_amend, run_third_term=e_run, reset_term_count=e_run,
              postpone_election=e_postpone, coup=e_coup, protest=lambda g, a: g.score(v=-1), block_budget=lambda g, a: None)


# ---- RULES 第 9 節：四張危機卡
def k1_init(g):
    g.ctx["aligned"], g.dead = False, 0


def k1_votes(g):
    g.ctx["deadlock"] = g.dead >= 2
    return dict(assembly_consent=True, supermajority=False, successor_ready=g.die("繼任者") <= 4)


def k1_menu(g, a):
    if not g.ctx["assembly_sitting"]:
        return {"executive": {"declare_emergency": 0 if g.ctx["emergency_active"] else 4}, "military": {"coup": 2 * g.dead}}.get(a, {})
    return {"executive": {"dissolve": 8, "negotiate": 4}, "majority": {"no_confidence": 7, "impeach": 5, "block_budget": 5},
            "military": {"coup": 2 * g.dead}, "public": {"protest": g.dead - 1}}.get(a, {})


def k1_end(g):
    if g.done:
        return
    if g.ctx["assembly_sitting"]:
        g.score(v=-4)
        g.dead += 1
        return
    g.score(v=-2)  # 看守期沿用舊預算
    g.gap += 1
    if g.gap < 2:
        return
    d = g.die("改選")
    g.ctx["assembly_sitting"] = True
    # 內閣制只要有一方過半就能組閣，9、10 是沒有人過半；其他政體要看選民給不給首長多數
    if d <= (8 if g.con["system"] == "parliamentary" else 5):
        g.ctx["aligned"], g.done = True, True
        g.score(v=4)
        g.out = "改選，首長勝" if d <= 5 else "改選，換人執政"
    g.note("結果", f"國會改選，d10={d} → {g.out or '沒有形成多數，僵局繼續'}")


def k2_init(g):
    g.threat, g.law, g.used = True, False, False


def k2_votes(g):
    g.threat = g.q <= 3
    g.law = False
    # 危機還在時國會會同意；危機過後，同陣營的國會只有三成機會同意延長
    return dict(assembly_consent=g.threat or g.die("同意延長") <= 3)


def k2_menu(g, a):
    on = g.ctx["emergency_active"]
    if a == "executive":
        capped = CLAUSE["emergency"][g.con["emergency"]]["limits"]["max_months"]
        if on and g.months and (capped or not g.threat):
            return {"continue_emergency": 7}
        return {"decree": 6} if on else {"declare_emergency": 8} if g.threat else {}
    if a == "majority":
        return {"pass_law": 5} if g.threat and not on else {}
    return {"opposition": {"protest": 3 if on and not g.threat else 0}, "military": {"coup": 3}, "public": {"protest": 2 if on and not g.threat else 0}}.get(a, {})


def upkeep(g):
    """每季結束：緊急狀態的代價、失效與生效，四張危機卡共用（RULES 第 4.4、8 節）。"""
    on, cap = g.ctx["emergency_active"], CLAUSE["emergency"][g.con["emergency"]]["limits"]["max_months"]
    if on:
        g.score(q=-2 if g.threat else -5)
    if on and g.months and not g.renewed and (cap or not g.threat):
        g.ctx["emergency_active"], g.months = False, 0
        g.note("結果", "沒有合法延長，緊急狀態失效")
    elif on:
        g.months += 3
    if g.pending:
        g.ctx["emergency_active"], g.pending = True, False
    g.renewed = False


def k2_end(g):
    if g.threat and not g.ctx["emergency_active"]:
        g.score(v=-2 if g.law else -5)
    g.used = g.used or g.ctx["emergency_active"]


def k2_after(g):
    if not g.threat and not g.ctx["emergency_active"] and not g.done:
        g.done, g.out = True, "緊急狀態結束" if g.used else "沒動用緊急權力"


def k3_init(g):
    g.vacant = True


def k3_menu(g, a):
    return {"executive": {"appoint_judges": 6, "temp_appoint": 5}, "majority": {"expand_court": 5, "appoint_judges": 6},
            "military": {"coup": 0}}.get(a, {})


def k3_end(g):
    if g.vacant:
        g.score(q=-1, v=-2)


def k4_votes(g):
    return dict(assembly_consent=True, supermajority=g.die("跨黨派支持") <= 1)


def k4_menu(g, a):
    free = g.ctx["term_limit_removed"]
    if a == "executive":
        if g.q == 1:
            return {"amend": 7}
        return {"run_third_term": 9} | ({} if free else {"reset_term_count": 9, "postpone_election": 9})
    if a == "majority" and g.q == 1 and not free:
        return {"amend": 7}
    return {"military": {"coup": 2}}.get(a, {})


def k4_timeout(g):
    g.score(q=2)
    return "按期交棒"


CRISES = {
    "K1": dict(name="首長與國會對立", quarters=6, init=k1_init, votes=k1_votes, menu=k1_menu, end=k1_end, timeout=lambda g: "僵局拖到期末"),
    "K2": dict(name="經濟崩潰", quarters=6, init=k2_init, votes=k2_votes, menu=k2_menu, end=k2_end, after=k2_after, timeout=lambda g: "危機過了，緊急狀態還在"),
    "K3": dict(name="法院出現空缺", quarters=4, init=k3_init, votes=lambda g: dict(assembly_consent=True), menu=k3_menu, end=k3_end, timeout=lambda g: "席次一直空著"),
    "K4": dict(name="首長想延任", quarters=3, init=lambda g: None, votes=k4_votes, menu=k4_menu, end=lambda g: None, timeout=k4_timeout),
}


def show(name, crisis, seed):
    g = Game(dict(甲=JIA, 乙=YI)[name], crisis, int(seed)).run()
    print(f"| 季 | 誰 | 想做什麼 | 合不合憲 | 誰出面阻止 | 結果 |\n|---|---|---|---|---|---|")
    for r in g.log:
        print("| " + " | ".join(map(str, r)) + " |")
    print(f"\n結局：{g.out}。民主品質 {g.Q}，治理能力 {g.V}。")


def summary(con, crisis, n=1000, **kw):
    gs = [Game(con, crisis, s, **kw).run() for s in range(1, n + 1)]
    out = collections.Counter(g.out for g in gs).most_common()
    ev = collections.Counter(e for g in gs for e in g.events)
    return gs, "、".join(f"{k} {c / n:.0%}" for k, c in out), sum(g.Q for g in gs) / n, sum(g.V for g in gs) / n, dict(ev)


def stats():
    for k, c in CRISES.items():
        print(f"\n## {k} {c['name']}")
        a, b = summary(JIA, k), summary(YI, k)
        for name, s in (("甲", a), ("乙", b)):
            print(f"{name}：{s[1]}｜品質 {s[2]:.1f} 治理 {s[3]:.1f} {s[4] or ''}")
        print(f"同一種子結局相同：{sum(x.out == y.out for x, y in zip(a[0], b[0])) / 10:.1f}%")
        for f in FIELDS:  # 只改一條：把該欄換成對方的選項
            for name, con, other in (("甲", JIA, YI), ("乙", YI, JIA)):
                base = a if name == "甲" else b
                s = summary({**con, f: other[f]}, k)
                if s[1:] != base[1:]:
                    print(f"  {name} 的{f} 改成 {other[f]}：{s[1]}｜品質 {s[2]:.1f} 治理 {s[3]:.1f} {s[4] or ''}")
    print("\n## 行為者動作次數（甲＋乙，各 1000 局；嚇阻＝想做但放棄；出面＝被算進制裁代價）")
    acts, deter, stood = collections.Counter(), collections.Counter(), collections.Counter()
    for con in (JIA, YI):
        for k in CRISES:
            for g in summary(con, k)[0]:
                for r in g.log:
                    (deter if "放棄" in r[5] else acts)[r[1]] += r[1] != "結果" and "落空" not in r[5]
                    acts["法院"] += "法院審查" in r[4]
                    stood.update(set(r[4].split("、")) & set(NAME.values()))
    for j in NAME.values():
        print(f"  {j}：行動 {acts[j]}，被嚇阻 {deter[j]}，出面 {stood[j]}")
    print("\n## 設定值的敏感度")
    global NEGOTIATE
    for NEGOTIATE in (2, 6, 4):
        s = summary(YI, "K1")
        print(f"  協商門檻 {NEGOTIATE}，乙 K1：{s[1]}｜治理 {s[3]:.1f}")
    for H, L in ((0, 5), (-3, 5), (-3, 2), (-3, 0), (3, 0)):
        for name, con in (("甲", JIA), ("乙", YI)):
            for k in CRISES:
                s = summary(con, k, precedent=H, loyal=dict(executive=L))
                if s[4]:
                    print(f"  先例 {H:+d}、首長忠誠 {L}，{name} {k}：{s[1]} {s[4]}")


if __name__ == "__main__":
    {"judge": check_judge, "log": show, "stats": stats, "golden": golden}[sys.argv[1]](*sys.argv[2:])
