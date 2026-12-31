# 図「アプリの変更が、本番に届くまで」を作る。
# 使い方: python make-dev-flow.py → dev-flow.html ができる。Chromeで開いて画像にする。
from pathlib import Path

W, LABEL_X, LABEL_W = 1800, 30, 270
GRID_X, COLS = 315, 6
COL_W = (W - 30 - GRID_X) / COLS
CARD_W, CARD_H, LANE_H, LANE_GAP = 200, 104, 134, 8

COLORS = {  # 濃い色, 薄い色
    "you": ("#E06F00", "#FFF0E1"),
    "lead": ("#1D5FC4", "#E6F0FD"),
    "design": ("#4A4FB5", "#ECEDFA"),
    "check": ("#A8327A", "#FBE9F4"),
    "make": ("#6A46B8", "#F0EAFB"),
    "test": ("#0B7C93", "#E2F5F8"),
    "git": ("#11804A", "#E3F6EB"),
    "dev": ("#5A6675", "#EEF1F4"),
    "prod": ("#B3261E", "#FCEBEA"),
}
LANES = {
    "you": ("依頼者", "決める人"),
    "lead": ("Claude 統括者", "進行と承認"),
    "design": ("Claude 設計担当", "設計書を書く"),
    "check": ("Claude 確認担当", "見つけるだけで、直さない"),
    "test": ("Claude テスト担当", "準備・作成・実施で別の担当"),
    "make": ("Claude 作る担当", "テストは変えない"),
    "git": ("GitHub", "保管と自動テスト"),
    "dev": ("開発環境", "公開前に試す場所"),
    "prod": ("本番環境", "みんなが使う場所"),
}

# 番号, 列, 段, 見出し, 補足, 承認の札, 戻りの札
YOU, AI = "依頼者が承認", "Claudeが承認"
PANELS = [
    {
        "title": "1　何を作るかを決める",
        "lanes": ["you", "lead", "design", "check", "test"],
        "cards": [
            ("①", 0, "lead", "要件書を書く", "依頼者の話を整理する", "", ""),
            ("②", 1, "you", "要件を承認", "設計書は見なくてよい", YOU, ""),
            ("③", 2, "design", "設計書を書く", "要件書をもとに書く", "", ""),
            ("④", 3, "check", "要件と設計<br>を照合", "", "", "漏れたら③へ"),
            ("⑤", 4, "lead", "設計を承認", "照合の結果を見る", AI, ""),
            ("⑥", 5, "test", "確認表を作る", "何を試すか先に決める", "", ""),
        ],
        "arrows": ["①②", "②③", "③④", "④⑤", "⑤⑥"],
    },
    {
        "title": "2　作って、同じテストを2回動かす",
        "lanes": ["lead", "check", "test", "make", "git"],
        "cards": [
            ("⑦", 0, "test", "テストを書く", "プログラムより先に", "", ""),
            ("⑧", 1, "make", "プログラム<br>を作る", "", "", ""),
            ("⑨", 2, "lead", "単体テスト", "1回目：PCの中", "", "不合格なら⑧へ"),
            ("⑩", 3, "lead", "マージ申請<br>を出す", "", "", ""),
            ("⑪", 4, "git", "自動テスト", "2回目：記録が残る", "", "不合格なら⑧へ"),
            ("⑫", 5, "check", "確認してマージ", "設計どおりかを見る", AI, "違えば⑧へ"),
        ],
        "arrows": ["⑦⑧", "⑧⑨", "⑨⑩", "⑩⑪", "⑪⑫"],
    },
    {
        "title": "3　開発環境で確かめて、本番に公開する",
        "lanes": ["you", "lead", "test", "dev", "prod"],
        "cards": [
            ("⑬", 0, "dev", "開発環境に<br>反映", "", "", ""),
            ("⑭", 1, "test", "総合テスト<br>受入テスト", "", "", "不合格なら⑦へ"),
            ("⑮", 2, "you", "5分触って確認", "画面が変わる時だけ", "", "直すなら①へ"),
            ("⑯", 3, "you", "本番公開<br>を承認", "", YOU, ""),
            ("⑰", 4, "prod", "同じ版を<br>デプロイ・公開", "", "", ""),
            ("⑱", 5, "lead", "公開後の確認", "異常なら前の版に戻す", "", ""),
        ],
        "arrows": ["⑬⑭", "⑭⑮", "⑮⑯", "⑯⑰", "⑰⑱"],
    },
]

boxes, lines = [], []


def panel(p, top):
    boxes.append(f'<div class="phase" style="left:{LABEL_X}px;top:{top}px;width:{W-60}px">{p["title"]}</div>')
    y0 = top + 62
    lane_y = {}
    for i, key in enumerate(p["lanes"]):
        y = y0 + i * (LANE_H + LANE_GAP)
        lane_y[key] = y
        dark, light = COLORS[key]
        name, sub = LANES[key]
        boxes.append(f'<div class="lane" style="left:{LABEL_X}px;top:{y}px;width:{W-60}px;height:{LANE_H}px;background:{light}"></div>')
        name = name.replace("Claude ", "<small>Claude</small><br>")
        boxes.append(f'<div class="label" style="left:{LABEL_X}px;top:{y}px;width:{LABEL_W}px;height:{LANE_H}px;background:{dark}"><b>{name}</b><span>{sub}</span></div>')
    pos = {}
    for num, col, lane, head, sub, ok, back in p["cards"]:
        x = GRID_X + col * COL_W + (COL_W - CARD_W) / 2
        y = lane_y[lane] + (LANE_H - CARD_H) / 2
        pos[num] = (x, y + CARD_H / 2)
        s = f"<span>{sub}</span>" if sub else ""
        boxes.append(f'<div class="card" style="left:{x}px;top:{y}px;width:{CARD_W}px;height:{CARD_H}px;border-color:{COLORS[lane][0]}"><i style="background:{COLORS[lane][0]}">{ord(num)-0x245F}</i><b>{head}</b>{s}</div>')
        if ok:
            boxes.append(f'<div class="ok" style="left:{x+CARD_W-124}px;top:{y-14}px;background:{COLORS["you"][0] if ok == YOU else COLORS["lead"][0]}">{ok}</div>')
        if back:
            boxes.append(f'<div class="back" style="left:{x+CARD_W/2-75}px;top:{y+CARD_H-13}px">{back}</div>')
    for a, b in p["arrows"]:
        (xa, ya), (xb, yb) = pos[a], pos[b]
        x1, x2 = xa + CARD_W, xb - 5
        mid = (x1 + xb) / 2 - 5
        lines.append(f'<path d="M{x1} {ya} H{mid} V{yb} H{x2}"/>')
    return y0 + len(p["lanes"]) * (LANE_H + LANE_GAP)


y = 130
for n, p in enumerate(PANELS):
    y = panel(p, y)
    if n < len(PANELS) - 1:
        boxes.append(f'<div class="next" style="top:{y-2}px">{p["cards"][-1][0]}の次は{PANELS[n+1]["cards"][0][0]}へ ▼</div>')
        y += 48
boxes.append(f'<div class="band" style="top:{y+10}px">依頼者が承認するのは、「要件」と「本番公開」の2つ。<br>作る・テストする・確認するを別の担当に分け、記録をGitHubに残す。</div>')
H = int(y + 14 + 128 + 26)

html = f"""<!doctype html><html lang="ja"><meta charset="utf-8"><title>アプリの変更が、本番に届くまで</title><style>
*{{box-sizing:border-box;margin:0}}
body{{width:{W}px;height:{H}px;position:relative;background:#FFFDF8;color:#0E1A3C;font-family:"BIZ UDPGothic","Yu Gothic UI",Meiryo,sans-serif;overflow:hidden}}
body>div,svg{{position:absolute}}
h1{{position:absolute;top:28px;width:100%;text-align:center;font-size:66px;line-height:1.2}}
.phase{{height:52px;border-radius:12px;background:#0E1A3C;color:#fff;font-size:30px;font-weight:700;line-height:52px;padding-left:22px}}
.lane,.label{{border-radius:14px}}
.label{{color:#fff;display:flex;flex-direction:column;justify-content:center;align-items:center;text-align:center;gap:6px}}
.label b{{font-size:32px;line-height:1.15}} .label small{{font-size:22px}} .label span{{font-size:19px}}
.card{{background:#fff;border:4px solid;border-radius:14px;display:flex;flex-direction:column;justify-content:center;align-items:center;text-align:center;gap:5px;padding:2px}}
.card b{{font-size:25px;line-height:1.25;white-space:nowrap}} .card span{{font-size:18px;white-space:nowrap}}
.card i{{position:absolute;left:-15px;top:-15px;width:40px;height:40px;border-radius:50%;color:#fff;font-style:normal;font-size:24px;font-weight:700;line-height:40px;text-align:center}}
.ok,.back{{font-weight:700;color:#fff;text-align:center;border-radius:14px;height:28px;line-height:28px}}
.ok{{width:132px;font-size:16px}}
.back{{width:150px;background:#fff;color:#C4161C;border:2px solid #C4161C;font-size:17px;line-height:24px}}
.next{{width:100%;text-align:center;font-size:26px;font-weight:700;line-height:44px}}
.band{{left:30px;width:{W-60}px;height:128px;border-radius:16px;background:#FFEFA8;display:flex;align-items:center;justify-content:center;text-align:center;font-size:36px;line-height:1.4;font-weight:700}}
path{{fill:none;stroke:#0E1A3C;stroke-width:5;stroke-linejoin:round;marker-end:url(#a)}}
</style><h1>アプリの変更が、本番に届くまで</h1>
{''.join(b for b in boxes)}
<svg width="{W}" height="{H}" style="left:0;top:0"><defs><marker id="a" markerUnits="userSpaceOnUse" markerWidth="18" markerHeight="22" refX="13" refY="11" orient="auto"><path d="M0 0 L18 11 L0 22 Z" style="fill:#0E1A3C;stroke:none;marker-end:none"/></marker></defs>{''.join(lines)}</svg></html>"""
Path(__file__).with_name("dev-flow.html").write_text(html, encoding="utf-8", newline="\n")
print(W, H)
