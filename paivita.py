# Hakee Liigan ottelut liiga.fi:stä ja kirjoittaa data.json-tiedoston.
import json, urllib.request
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

now = datetime.now(timezone.utc)
season = now.year + (now.month >= 7)
url = f"https://liiga.fi/api/v2/games?tournament=runkosarja&season={season}"
req = urllib.request.Request(url, headers={"User-Agent": "jaasyke", "Accept": "application/json"})
games = json.load(urllib.request.urlopen(req, timeout=60))

table, results, upcoming = {}, [], []
for g in sorted(games, key=lambda g: g["start"]):
    h, a = g["homeTeam"], g["awayTeam"]
    home, away = h["teamName"], a["teamName"]
    for n in (home, away):
        table.setdefault(n, dict(team=n, games=0, wins=0, otw=0, otl=0, losses=0, gf=0, ga=0, points=0))
    start = datetime.fromisoformat(g["start"].replace("Z", "+00:00"))
    local = start.astimezone(ZoneInfo("Europe/Helsinki"))
    date = f"{local.day}.{local.month}."
    hg, ag = h.get("goals") or 0, a.get("goals") or 0
    if g.get("ended"):
        kind = g.get("finishedType") or ""
        tag = " VL" if "WINNING_SHOT" in kind else " JA" if "EXTENDED" in kind else ""
        results.append(dict(date=date, home=home, away=away, score=f"{hg}–{ag}{tag}", iso=g["start"]))
        for name, f, v in ((home, hg, ag), (away, ag, hg)):
            t = table[name]
            key = ("otw" if tag else "wins") if f > v else ("otl" if tag else "losses")
            t[key] += 1
            t["games"] += 1; t["gf"] += f; t["ga"] += v
            t["points"] += {"wins": 3, "otw": 2, "otl": 1, "losses": 0}[key]
    else:
        upcoming.append(dict(date=date, time=local.strftime("%H:%M"), iso=g["start"],
                             home=home, away=away, live=bool(g.get("started")), hg=hg, ag=ag))

standings = sorted(table.values(), key=lambda t: (-t["points"], t["ga"] - t["gf"], -t["gf"]))
for i, t in enumerate(standings, 1):
    t["rank"] = i
results.reverse()

news = []
if results:
    day = results[0]["date"]
    todays = [r for r in results if r["date"] == day]
    news.append(dict(id=f"round-{day}", title=f"Pelipäivän {day} tulokset",
                     text=", ".join(f'{r["home"]} {r["score"]} {r["away"]}' for r in todays),
                     teams=[n for r in todays for n in (r["home"], r["away"])]))

data = dict(season=season, standings=standings, results=results[:60], upcoming=upcoming[:16], news=news)
if not results and not upcoming:
    raise SystemExit("Ei otteluita, data.json jätetään ennalleen.")
try:
    with open("data.json", encoding="utf-8") as f:
        old = json.load(f)
except (OSError, ValueError):
    old = {}
old.pop("updated", None)
if data != old:
    data = dict(updated=now.strftime("%Y-%m-%dT%H:%M:%S.000Z"), **data)
    with open("data.json", "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
