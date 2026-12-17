// Jääsyke: hakee Liigan ottelut ilmaisesta rajapinnasta ja kirjoittaa data.json.
// Ajo: node scripts/update-data.mjs   (testi: node scripts/update-data.mjs --file mock.json)
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const OUT = 'data.json';
const TZ = 'Europe/Helsinki';

// Sovelluksen joukkuenimi -> nimet, joilla rajapinta joukkueen voi kertoa (pienillä kirjaimilla)
const TEAMS = {
  Lukko: ['lukko'], Ilves: ['ilves'], JYP: ['jyp'], Jukurit: ['jukurit'], SaiPa: ['saipa'],
  TPS: ['tps'], 'Ässät': ['ässät', 'assat'], 'K-Espoo': ['k-espoo', 'kiekko-espoo', 'espoo'],
  'Kärpät': ['kärpät', 'karpat'], HIFK: ['hifk'], Tappara: ['tappara'], HPK: ['hpk'],
  KalPa: ['kalpa'], Pelicans: ['pelicans'], Sport: ['sport'], Jokerit: ['jokerit'], KooKoo: ['kookoo'],
};
const unknown = new Set();
const norm = (raw) => {
  const s = String(raw || '').trim().toLowerCase();
  for (const [name, al] of Object.entries(TEAMS)) if (al.some((a) => s === a || s.includes(a))) return name;
  unknown.add(String(raw));
  return null;
};

// Kausi nimetään päättymisvuoden mukaan: syksy 2026 -> 2027
const now = new Date();
const season = process.env.SEASON || String(now.getUTCMonth() >= 6 ? now.getUTCFullYear() + 1 : now.getUTCFullYear());

async function load() {
  const i = process.argv.indexOf('--file');
  if (i > 0) return JSON.parse(readFileSync(process.argv[i + 1], 'utf8'));
  const url = `https://liiga.fi/api/v2/games?tournament=runkosarja&season=${season}`;
  const r = await fetch(url, {
    headers: { accept: 'application/json', 'user-agent': 'Mozilla/5.0 (Jaasyke data updater)' },
    signal: AbortSignal.timeout(25000),
  });
  if (!r.ok) throw new Error(`Liiga vastasi ${r.status}`);
  return r.json();
}

const parts = (iso) => {
  const o = {};
  for (const p of new Intl.DateTimeFormat('fi-FI', {
    timeZone: TZ, day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(iso))) o[p.type] = p.value;
  return o;
};
const dateStr = (iso) => { const p = parts(iso); return `${+p.day}.${+p.month}.`; };
const timeStr = (iso) => { const p = parts(iso); return `${p.hour}:${p.minute}`; };
const dayKey = (iso) => { const p = parts(iso); return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`; };

const raw = await load();
const list = Array.isArray(raw) ? raw : raw.games || [];
if (!list.length) throw new Error('Otteluita ei löytynyt');

const games = list.map((g) => {
  const home = norm(g.homeTeam?.teamName ?? g.homeTeam?.name);
  const away = norm(g.awayTeam?.teamName ?? g.awayTeam?.name);
  const ft = String(g.finishedType || '');
  const ended = !!g.ended || /ENDED/.test(ft);
  return {
    home, away, iso: g.start, ended, started: !!g.started,
    hg: +(g.homeTeam?.goals ?? 0), ag: +(g.awayTeam?.goals ?? 0),
    ot: /EXTENDED/.test(ft) ? 'JA' : /SHOOT/.test(ft) ? 'VL' : '',
  };
}).filter((g) => g.home && g.away && g.iso);

if (unknown.size) throw new Error('Tuntemattomia joukkueita: ' + [...unknown].join(', ') + ' (lisää TEAMS-listaan)');

// Sarjataulukko lasketaan päättyneistä otteluista: 3 p voitto, 2 p JA/VL-voitto, 1 p JA/VL-tappio
const tbl = Object.fromEntries(Object.keys(TEAMS).map((t) => [t, { team: t, games: 0, wins: 0, otw: 0, otl: 0, losses: 0, gf: 0, ga: 0, points: 0 }]));
for (const g of games.filter((x) => x.ended)) {
  const h = tbl[g.home], a = tbl[g.away];
  for (const [t, f, ag] of [[h, g.hg, g.ag], [a, g.ag, g.hg]]) {
    t.games++; t.gf += f; t.ga += ag;
    if (f > ag) { if (g.ot) { t.otw++; t.points += 2; } else { t.wins++; t.points += 3; } }
    else if (g.ot) { t.otl++; t.points += 1; } else t.losses++;
  }
}
const standings = Object.values(tbl)
  .sort((p, q) => q.points - p.points || p.games - q.games || (q.gf - q.ga) - (p.gf - p.ga) || q.gf - p.gf)
  .map((t, i) => ({ ...t, rank: i + 1 }));

const ended = games.filter((g) => g.ended).sort((a, b) => Date.parse(b.iso) - Date.parse(a.iso));
const results = ended.slice(0, 60).map((g) => ({
  date: dateStr(g.iso), home: g.home, away: g.away, score: `${g.hg}–${g.ag}${g.ot ? ' ' + g.ot : ''}`, iso: g.iso,
}));
const upcoming = games
  .filter((g) => !g.ended && (g.started || Date.parse(g.iso) > Date.now() - 4 * 36e5))
  .sort((a, b) => Date.parse(a.iso) - Date.parse(b.iso))
  .slice(0, 16)
  .map((g) => ({ date: dateStr(g.iso), time: timeStr(g.iso), iso: g.iso, home: g.home, away: g.away, live: g.started && !g.ended, hg: g.hg, ag: g.ag }));

// Uutiset muodostetaan tuloksista
const news = [];
if (ended.length) {
  const day = dayKey(ended[0].iso), rd = ended.filter((g) => dayKey(g.iso) === day);
  const best = [...rd].sort((a, b) => Math.abs(b.hg - b.ag) - Math.abs(a.hg - a.ag))[0];
  const w = best.hg > best.ag ? best.home : best.away, l = w === best.home ? best.away : best.home;
  news.push({
    id: `round-${day}`,
    title: `${w} kaatoi ${l} ${Math.max(best.hg, best.ag)}–${Math.min(best.hg, best.ag)}${best.ot ? ' (' + best.ot + ')' : ''}`,
    text: `Pelipäivän ${dateStr(rd[0].iso)} tulokset: ` + rd.map((g) => `${g.home} ${g.hg}–${g.ag}${g.ot ? ' (' + g.ot + ')' : ''} ${g.away}`).join(', ') + '.',
    teams: [...new Set(rd.flatMap((g) => [g.home, g.away]))],
  });
}
if (standings[0].points > 0) {
  const [a, b] = standings;
  news.push(a.points === b.points
    ? { id: `leader-${a.team}-${b.team}-${a.points}`, title: `${a.team} ja ${b.team} tasapisteissä kärjessä`, text: `Molemmilla on ${a.points} pistettä. ${a.team} on pelannut ${a.games} ottelua ja ${b.team} ${b.games}.`, teams: [a.team, b.team] }
    : { id: `leader-${a.team}-${a.points}`, title: `${a.team} johtaa sarjaa`, text: `${a.team} on kärjessä ${a.points} pisteellä. Toisena ${b.team} (${b.points} p).`, teams: [a.team, b.team] });
}
if (upcoming.length) {
  const day = dayKey(upcoming[0].iso), nx = upcoming.filter((g) => dayKey(g.iso) === day);
  news.push({
    id: `next-${day}`, title: `Seuraavaksi pelataan ${upcoming[0].date}`,
    text: 'Vuorossa ' + nx.map((g) => `${g.home}–${g.away} klo ${g.time}`).join(', ') + '.',
    teams: [...new Set(nx.flatMap((g) => [g.home, g.away]))],
  });
}

if (standings.length !== 17) throw new Error('Taulukossa pitää olla 17 joukkuetta');

const feed = { season: +season, standings, results, upcoming, news };
const prev = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : null;
const strip = (o) => { const c = { ...o }; delete c.updated; return JSON.stringify(c); };
// Kirjoitetaan vain, jos jokin muuttui. Näin sovellus osaa kertoa "tiedot ovat ajan tasalla".
if (prev && strip(prev) === strip(feed) && !process.argv.includes('--force')) {
  console.log('Ei muutoksia');
} else {
  writeFileSync(OUT, JSON.stringify({ updated: new Date().toISOString(), ...feed }, null, 1) + '\n');
  console.log(`data.json päivitetty: ${ended.length} päättynyttä, ${upcoming.length} tulevaa ottelua`);
}
