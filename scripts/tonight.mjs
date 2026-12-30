// One-off: run the Betting Projector model on every NBA and NHL game on a given day (default: today in New York),
// not just New York teams. Same ratings, market blend and lean thresholds as scripts/projector.mjs.
// Usage: node scripts/tonight.mjs [YYYYMMDD]  (reads sports/data/league-games.json if present)
import fs from 'node:fs';
import { fitRatings, project, compare } from './projector.mjs';
import { parseOdds } from '../sports/js/espn.mjs';

const ESPN = 'https://site.api.espn.com/apis/site/v2/sports';
const SPORTS = {
  nba: { sport: 'basketball', league: 'nba', sd: 12, k: 18, hfa: 2.0, market: 0.7, early: 20, spreadEdge: 1.5, totalEdge: 3 },
  nhl: { sport: 'hockey', league: 'nhl', k: 18, hfa: 0.12, market: 0.7, early: 20, spreadEdge: null, totalEdge: 0.35, poisson: true },
};
const nyDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date()).replace(/-/g, '');
const DAY = process.argv[2] || nyDay();
const ymd = (d) => d.toISOString().slice(0, 10).replace(/-/g, '');
const get = async (u) => { for (let i = 0; i < 3; i++) { try { const r = await fetch(u, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; NYSportsBar/1.0)' } }); if (r.ok) return r.json(); } catch {} await new Promise((s) => setTimeout(s, 800)); } return null; };
const rows = (board) => (board?.events || []).flatMap((e) => {
  const c = e.competitions?.[0]; if (!c || !e.status?.type?.completed || (e.season?.type && e.season.type !== 2)) return [];
  const h = c.competitors.find((x) => x.homeAway === 'home'), a = c.competitors.find((x) => x.homeAway === 'away');
  return [[e.date, h.team.abbreviation, a.team.abbreviation, Number(h.score), Number(a.score), c.neutralSite ? 1 : 0]];
});
const r1 = (x, d = 1) => Math.round(x * 10 ** d) / 10 ** d;

let stored = {};
try { stored = JSON.parse(fs.readFileSync('sports/data/league-games.json', 'utf8')).games || {}; } catch {}
const out = { day: DAY, games: [] };
for (const key of ['nba', 'nhl']) {
  const cfg = SPORTS[key];
  const base = `${ESPN}/${cfg.sport}/${cfg.league}/scoreboard`;
  // Season results: stored file, topped up with every day since its last game (through yesterday).
  let all = stored[key] || [];
  const start = all.length ? new Date(Date.parse(all[all.length - 1][0]) - 2 * 864e5) : new Date(Date.UTC(2026, 9, 1));
  all = all.filter((r) => Date.parse(r[0]) < start.getTime());
  const days = [];
  for (let d = start; ymd(d) < DAY; d = new Date(d.getTime() + 864e5)) days.push(ymd(d));
  for (let i = 0; i < days.length; i += 6) for (const b of await Promise.all(days.slice(i, i + 6).map((d) => get(`${base}?dates=${d}&limit=100`)))) all.push(...rows(b));
  const seen = new Set();
  all = all.filter((r) => { const k = r.slice(0, 3).join('|'); return !seen.has(k) && seen.add(k); }).sort((a, b) => a[0].localeCompare(b[0]));
  const fit = fitRatings(all, cfg);
  console.log(`${key}: ${all.length} completed games, last ${all[all.length - 1]?.[0]}`);

  const board = await get(`${base}?dates=${DAY}&limit=100`);
  for (const e of board?.events || []) {
    const c = e.competitions?.[0]; if (!c) continue;
    const h = c.competitors.find((x) => x.homeAway === 'home'), a = c.competitors.find((x) => x.homeAway === 'away');
    const H = h.team.abbreviation, A = a.team.abbreviation;
    const odds = parseOdds(c.odds, { home: true, abbr: H, oppAbbr: A, sport: cfg.sport });
    const p = project(fit, cfg, H, A, true, odds, !!c.neutralSite);
    if (!p) { out.games.push({ league: key, home: H, away: A, note: 'no projection' }); continue; }
    const cmp = compare(p, odds, cfg) || {};
    out.games.push({
      league: key, time: e.date, state: e.status?.type?.state, status: e.status?.type?.shortDetail,
      home: H, away: A, homeName: h.team.displayName, awayName: a.team.displayName,
      score: e.status?.type?.state !== 'pre' ? `${A} ${a.score}, ${H} ${h.score}` : null,
      odds: odds ? { provider: odds.provider, spread: odds.spread, total: odds.total, homeMl: odds.ml, awayMl: odds.oppMl } : null,
      proj: { home: r1(p.nyPts, 2), away: r1(p.oppPts, 2), margin: r1(p.margin, 2), total: r1(p.total, 2), homeWin: r1(p.win, 3), model: { margin: r1(p.model.margin, 2), total: r1(p.model.total, 2) }, marketWeight: p.marketWeight },
      spread: cmp.spread ? { edge: r1(cmp.spread.edge, 2), lean: cmp.spread.lean && (cmp.spread.lean === 'ny' ? H : A) } : null,
      totalPick: cmp.total ? { edge: r1(cmp.total.edge, 2), lean: cmp.total.lean, over: cmp.total.over != null ? r1(cmp.total.over, 3) : null } : null,
      ml: cmp.ml ? { market: r1(cmp.ml.market, 3), edge: r1(cmp.ml.edge, 3), ev: r1(cmp.ml.ev, 3), lean: cmp.ml.lean && (cmp.ml.lean === 'ny' ? H : A) } : null,
    });
  }
}
console.log('RESULT_JSON ' + JSON.stringify(out));
