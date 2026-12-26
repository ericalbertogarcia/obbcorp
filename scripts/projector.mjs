// Betting Projector: our own projections for upcoming New York games, compared with the betting line.
//
// The model, per league: every completed game this season goes into two ridge-regression fits.
//   margin:  home score - away score = rating(home) - rating(away) + home edge
//   points:  a team's score = league average + offense(team) - defense(opponent) (+ half the home edge at home)
// Ridge shrinkage pulls every team toward average, so a few games can't produce wild ratings.
// A game's projected margin and total come from those fits; win chance assumes the margin is
// normally spread around the projection (SD per sport below).
//
// The record is a walk-forward backtest: each past New York game with a line is projected using only
// games played before it, then graded against that line. No game is ever graded with hindsight.

const SPORTS = {
  nfl: { sport: 'football', league: 'nfl', sd: 13.5, shrink: 3, spreadEdge: 2.5, totalEdge: 3, mlEdge: 0.05 },
  nba: { sport: 'basketball', league: 'nba', sd: 12, shrink: 4, spreadEdge: 3, totalEdge: 5, mlEdge: 0.05 },
  nhl: { sport: 'hockey', league: 'nhl', sd: 2.3, shrink: 6, spreadEdge: null, totalEdge: 0.6, mlEdge: 0.05 },
};
const GAMES_REFRESH_HOURS = 6;
const MIN_GAMES = 40;
const ESPN = 'https://site.api.espn.com/apis/site/v2/sports';

const ymd = (d) => d.toISOString().slice(0, 10).replace(/-/g, '');

// Completed games as compact rows: [date, home abbr, away abbr, home score, away score].
function rowsFromBoard(board) {
  const out = [];
  for (const e of board.events || []) {
    const c = e.competitions?.[0];
    if (!c || !e.status?.type?.completed) continue;
    if (e.season?.type && e.season.type !== 2) continue; // regular season only
    const home = c.competitors?.find((x) => x.homeAway === 'home');
    const away = c.competitors?.find((x) => x.homeAway === 'away');
    const hs = Number(home?.score), as = Number(away?.score);
    if (!home || !away || Number.isNaN(hs) || Number.isNaN(as)) continue;
    out.push([e.date, home.team.abbreviation, away.team.abbreviation, hs, as, c.neutralSite ? 1 : 0]);
  }
  return out;
}

async function leagueGames(key, cfg, { fetchJSON, attempt }, cached = []) {
  const base = `${ESPN}/${cfg.sport}/${cfg.league}/scoreboard`;
  const rows = [];
  if (key === 'nfl') {
    for (let week = 1; week <= 18; week++) {
      const board = await attempt(`projector nfl week ${week}`, () => fetchJSON(`${base}?seasontype=2&week=${week}`));
      if (board) rows.push(...rowsFromBoard(board));
    }
  } else {
    // ESPN refuses date ranges here, so it's one request per day. Only days after the last stored game
    // (less two, for late finishes) are fetched; the first run pulls the season so far.
    const start = new Date(Date.UTC(new Date().getUTCFullYear() - (new Date().getUTCMonth() < 7 ? 1 : 0), 9, 1));
    const last = cached.length ? new Date(Date.parse(cached[cached.length - 1][0]) - 2 * 864e5) : start;
    rows.push(...cached.filter((r) => Date.parse(r[0]) < last.getTime()));
    const days = [];
    for (let d = new Date(Math.max(start, last)); d <= new Date(); d = new Date(d.getTime() + 864e5)) days.push(ymd(d));
    for (let i = 0; i < days.length; i += 6) {
      const boards = await Promise.all(days.slice(i, i + 6).map((day) => attempt(`projector ${key} ${day}`, () => fetchJSON(`${base}?dates=${day}&limit=100`))));
      for (const board of boards) if (board) rows.push(...rowsFromBoard(board));
    }
  }
  const seen = new Set();
  return rows.filter((r) => { const k = r.slice(0, 3).join('|'); return !seen.has(k) && seen.add(k); }).sort((a, b) => a[0].localeCompare(b[0]));
}

// Ridge least squares by coordinate descent; small leagues, so a few dozen sweeps is plenty.
export function fitRatings(games, shrink) {
  const teams = [...new Set(games.flatMap((g) => [g[1], g[2]]))];
  const r = Object.fromEntries(teams.map((t) => [t, 0]));
  const off = Object.fromEntries(teams.map((t) => [t, 0]));
  const def = Object.fromEntries(teams.map((t) => [t, 0]));
  let hfa = 0;
  const avg = games.reduce((s, g) => s + g[3] + g[4], 0) / (2 * games.length || 1);
  const byTeam = Object.fromEntries(teams.map((t) => [t, []]));
  games.forEach((g, i) => { byTeam[g[1]].push(i); byTeam[g[2]].push(i); });
  for (let sweep = 0; sweep < 60; sweep++) {
    // home edge
    let num = 0, n = 0;
    for (const g of games) if (!g[5]) { num += g[3] - g[4] - (r[g[1]] - r[g[2]]); n++; }
    hfa = n ? num / n : 0;
    for (const t of teams) {
      let sum = 0;
      for (const i of byTeam[t]) {
        const g = games[i];
        const h = g[5] ? 0 : hfa;
        sum += g[1] === t ? g[3] - g[4] - h + r[g[2]] : g[4] - g[3] + h + r[g[1]];
      }
      r[t] = sum / (byTeam[t].length + shrink);
      // points: score(t) = avg + off(t) - def(opp) + h/2 at home
      let so = 0, sd = 0;
      for (const i of byTeam[t]) {
        const g = games[i];
        const h = g[5] ? 0 : hfa / 2;
        if (g[1] === t) { so += g[3] - avg - h + def[g[2]]; sd += avg - h - g[4] + off[g[2]]; }
        else { so += g[4] - avg + h + def[g[1]]; sd += avg + h - g[3] + off[g[1]]; }
      }
      off[t] = so / (byTeam[t].length + shrink);
      def[t] = sd / (byTeam[t].length + shrink);
    }
  }
  return { r, off, def, hfa, avg, n: games.length };
}

// Standard normal CDF.
const phi = (x) => 0.5 * (1 + Math.tanh(Math.sqrt(2 / Math.PI) * (x + 0.044715 * x ** 3)));
const implied = (ml) => (ml == null ? null : ml < 0 ? -ml / (-ml + 100) : 100 / (ml + 100));

// Projection from New York's side. `home` is whether New York is home; `neutral` for neutral sites.
export function project(fit, cfg, ny, opp, home, neutral = false) {
  if (!(ny in fit.r) || !(opp in fit.r)) return null;
  const h = neutral ? 0 : home ? fit.hfa : -fit.hfa;
  const margin = fit.r[ny] - fit.r[opp] + h;
  const nyPts = fit.avg + fit.off[ny] - fit.def[opp] + h / 2;
  const oppPts = fit.avg + fit.off[opp] - fit.def[ny] - h / 2;
  return { margin, total: nyPts + oppPts, nyPts, oppPts, win: phi(margin / cfg.sd) };
}

// Compares a projection with the line. odds.spread and odds.ml are from New York's side.
export function compare(p, odds, cfg) {
  if (!p || !odds) return null;
  const out = {};
  if (odds.spread != null && cfg.spreadEdge != null) {
    const edge = p.margin + odds.spread; // > 0: New York covers by this much
    out.spread = { line: odds.spread, edge, lean: Math.abs(edge) >= cfg.spreadEdge ? (edge > 0 ? 'ny' : 'opp') : null };
  }
  if (odds.total != null) {
    const edge = p.total - odds.total;
    out.total = { line: odds.total, edge, lean: Math.abs(edge) >= cfg.totalEdge ? (edge > 0 ? 'over' : 'under') : null };
  }
  const a = implied(odds.ml), b = implied(odds.oppMl);
  if (a != null && b != null) {
    const market = a / (a + b); // vig removed
    const edge = p.win - market;
    out.ml = { ml: odds.ml, oppMl: odds.oppMl, market, edge, lean: Math.abs(edge) >= cfg.mlEdge ? (edge > 0 ? 'ny' : 'opp') : null };
  }
  return out;
}

function grade(cmp, us, them) {
  const res = {};
  const m = us - them;
  if (cmp.spread?.lean) {
    const cover = m + cmp.spread.line;
    res.spread = cover === 0 ? 'P' : (cover > 0) === (cmp.spread.lean === 'ny') ? 'W' : 'L';
  }
  if (cmp.total?.lean) {
    const t = us + them;
    res.total = t === cmp.total.line ? 'P' : (t > cmp.total.line) === (cmp.total.lean === 'over') ? 'W' : 'L';
  }
  if (cmp.ml?.lean) res.ml = (m > 0) === (cmp.ml.lean === 'ny') ? 'W' : 'L';
  return res;
}

const round = (x, d = 1) => Math.round(x * 10 ** d) / 10 ** d;

// `stored` is the last league-games file ({ at, games }); the season's games live there, not in feed.json,
// so visitors don't download them.
export async function projector(teams, teamOut, stored, helpers) {
  const cache = stored?.games || {};
  const fresh = stored?.at && Date.now() - Date.parse(stored.at) < GAMES_REFRESH_HOURS * 36e5;
  const nyTeams = teams.filter((t) => SPORTS[t.espnLeague]);
  const games = {};
  for (const key of [...new Set(nyTeams.map((t) => t.espnLeague))]) {
    games[key] = fresh && cache[key]?.length ? cache[key] : await leagueGames(key, SPORTS[key], helpers, cache[key] || []);
    if (!games[key].length && cache[key]?.length) games[key] = cache[key];
  }

  const upcoming = [];
  const record = { spread: [0, 0, 0], total: [0, 0, 0], ml: [0, 0, 0], picks: [] };
  const tally = (k, r) => { record[k][r === 'W' ? 0 : r === 'L' ? 1 : 2]++; };

  for (const t of nyTeams) {
    const cfg = SPORTS[t.espnLeague];
    const all = games[t.espnLeague] || [];
    const info = teamOut[t.key] || {};
    const abbr = (info.abbr || t.espn).toUpperCase();
    const me = all.some((g) => g[1] === abbr || g[2] === abbr) ? abbr : null;
    if (!me || all.length < MIN_GAMES) continue;

    // Upcoming game
    const g = info.nextGame;
    if (g && g.state === 'pre' && g.opponentAbbr && Date.parse(g.date) - Date.now() < 8 * 864e5) {
      const fit = fitRatings(all, cfg.shrink);
      const p = project(fit, cfg, me, g.opponentAbbr, g.home);
      if (p) {
        const cmp = compare(p, g.odds, cfg) || {};
        upcoming.push({
          team: t.key, league: t.league, gameId: g.id, date: g.date, home: g.home, opponent: g.opponent, opponentAbbr: g.opponentAbbr, provider: g.odds?.provider || '',
          proj: { nyPts: round(p.nyPts), oppPts: round(p.oppPts), margin: round(p.margin), total: round(p.total), win: round(p.win, 3) },
          spread: cmp.spread ? { line: cmp.spread.line, edge: round(cmp.spread.edge), lean: cmp.spread.lean } : null,
          total: cmp.total ? { line: cmp.total.line, edge: round(cmp.total.edge), lean: cmp.total.lean } : null,
          ml: cmp.ml ? { ml: cmp.ml.ml, oppMl: cmp.ml.oppMl, market: round(cmp.ml.market, 3), edge: round(cmp.ml.edge, 3), lean: cmp.ml.lean } : null,
        });
      }
    }

    // Walk-forward record on finished games with a line
    for (const r of info.results || []) {
      if (!r.odds || r.us === '' || r.them === '') continue;
      const before = all.filter((x) => x[0] < r.date);
      if (before.length < MIN_GAMES) continue;
      const p = project(fitRatings(before, cfg.shrink), cfg, me, r.opponentAbbr, r.home);
      const cmp = compare(p, r.odds, cfg);
      if (!cmp) continue;
      const res = grade(cmp, Number(r.us), Number(r.them));
      for (const k of Object.keys(res)) tally(k, res[k]);
      if (Object.keys(res).length) record.picks.push({ team: t.key, date: r.date, opponentAbbr: r.opponentAbbr, home: r.home, score: `${r.us}-${r.them}`,
        spread: cmp.spread?.lean ? { line: cmp.spread.line, lean: cmp.spread.lean, result: res.spread } : null,
        total: cmp.total?.lean ? { line: cmp.total.line, lean: cmp.total.lean, result: res.total } : null,
        ml: cmp.ml?.lean ? { lean: cmp.ml.lean, result: res.ml } : null });
    }
  }
  record.picks.sort((a, b) => b.date.localeCompare(a.date));
  record.picks = record.picks.slice(0, 40);
  upcoming.sort((a, b) => a.date.localeCompare(b.date));
  const at = fresh ? stored.at : new Date().toISOString();
  return {
    data: { updatedAt: new Date().toISOString(), gamesAt: at, counts: Object.fromEntries(Object.entries(games).map(([k, v]) => [k, v.length])), upcoming, record },
    store: { at, games },
  };
}
