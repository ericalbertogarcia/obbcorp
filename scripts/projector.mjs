// Betting Projector: our own projections for upcoming New York games, compared with the betting line.
//
// How it works (see the research notes behind each number in the comments):
// 1. Ratings. Every completed game this season goes into ridge regressions: a margin rating per team, plus
//    offense and defense ratings for totals. Home edge is fixed at today's measured values (NFL 1.5 pts,
//    NBA 2.0, NHL 0.12 goals) instead of fitted, and each team is shrunk toward average as if it had k extra
//    average games (NFL 5, NBA/NHL 18), so early-season ratings can't run wild.
// 2. Blend with the market. Betting markets are sharp, so our number is mostly the market's with our model
//    pulling it: 65% market for the NFL, 70% for the NBA and NHL, 80% early in the season. A lean is only
//    flagged when the blended number still clears a threshold. This is what stops the old model's habit of
//    calling every underdog value.
// 3. Probabilities. NFL margins use a normal curve reweighted for key numbers (3, 7, 6, 10, 14, 4 happen far
//    more often than a smooth curve says), so cover and push chances are realistic. NBA uses a normal curve.
//    NHL uses Poisson goals with extra regulation ties (OT happens in about 22% of games) and OT/shootout
//    goals counted in totals. Vig is removed with the power method, which respects the favorite-longshot bias.
// 4. Leans need real expected value: NFL spreads 2.5% EV at -110; moneylines a 3-point edge and 3% EV
//    (4 points for +200 or longer); totals NFL 1.5 pts, NBA 3, NHL 0.35 goals; NBA spreads 1.5 pts.
//
// The record is a walk-forward backtest: each past New York game with a line is projected using only
// games played before it, then graded against that line. No game is ever graded with hindsight.

const SPORTS = {
  nfl: { sport: 'football', league: 'nfl', sd: 13.5, k: 5, hfa: 1.5, market: 0.65, early: 6, spreadEdge: null, spreadEV: 0.025, totalEdge: 1.5, keyNumbers: true },
  nba: { sport: 'basketball', league: 'nba', sd: 12, k: 18, hfa: 2.0, market: 0.7, early: 20, spreadEdge: 1.5, totalEdge: 3 },
  nhl: { sport: 'hockey', league: 'nhl', k: 18, hfa: 0.12, market: 0.7, early: 20, spreadEdge: null, totalEdge: 0.35, poisson: true },
};
const EARLY_MARKET = 0.8;
const ML_EDGE = 0.03, ML_EDGE_LONGSHOT = 0.04, ML_EV = 0.03;
const NHL_TIE = 0.225; // share of NHL games tied after regulation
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

// Ridge least squares by coordinate descent, home edge fixed.
export function fitRatings(games, cfg) {
  const { k, hfa } = cfg;
  const teams = [...new Set(games.flatMap((g) => [g[1], g[2]]))];
  const r = Object.fromEntries(teams.map((t) => [t, 0]));
  const off = Object.fromEntries(teams.map((t) => [t, 0]));
  const def = Object.fromEntries(teams.map((t) => [t, 0]));
  const avg = games.reduce((s, g) => s + g[3] + g[4], 0) / (2 * games.length || 1);
  const byTeam = Object.fromEntries(teams.map((t) => [t, []]));
  games.forEach((g, i) => { byTeam[g[1]].push(i); byTeam[g[2]].push(i); });
  for (let sweep = 0; sweep < 60; sweep++) {
    for (const t of teams) {
      let sum = 0, so = 0, sd = 0;
      for (const i of byTeam[t]) {
        const g = games[i];
        const h = g[5] ? 0 : hfa;
        if (g[1] === t) { sum += g[3] - g[4] - h + r[g[2]]; so += g[3] - avg - h / 2 + def[g[2]]; sd += avg - h / 2 - g[4] + off[g[2]]; }
        else { sum += g[4] - g[3] + h + r[g[1]]; so += g[4] - avg + h / 2 + def[g[1]]; sd += avg + h / 2 - g[3] + off[g[1]]; }
      }
      const n = byTeam[t].length + k;
      r[t] = sum / n; off[t] = so / n; def[t] = sd / n;
    }
  }
  return { r, off, def, avg, n: games.length, played: Object.fromEntries(teams.map((t) => [t, byTeam[t].length])) };
}

// ── probability helpers ──
const erf = (x) => { const t = 1 / (1 + 0.3275911 * Math.abs(x)); const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x); return x >= 0 ? y : -y; };
const Phi = (x) => 0.5 * (1 + erf(x / Math.SQRT2));
const toDec = (ml) => (ml > 0 ? 1 + ml / 100 : 1 + 100 / -ml);
// Power-method vig removal: find k so the two implied chances raised to k sum to 1.
export function fairProbs(ml, oppMl) {
  if (ml == null || oppMl == null) return null;
  const a = 1 / toDec(ml), b = 1 / toDec(oppMl);
  let lo = 0.5, hi = 3;
  for (let i = 0; i < 60; i++) { const k = (lo + hi) / 2; (a ** k + b ** k > 1 ? (lo = k) : (hi = k)); }
  const k = (lo + hi) / 2;
  return [a ** k, b ** k];
}

// NFL final-margin frequencies (1999–2025) for key numbers, both signs combined.
const NFL_KEYS = { 3: 0.151, 7: 0.09, 6: 0.06, 10: 0.055, 14: 0.049, 4: 0.049, 1: 0.035, 0: 0.003 };
// Distribution of New York's margin (integers -60..60).
function marginDist(mu, cfg) {
  const out = new Map();
  const base = (m) => Phi((m + 0.5 - mu) / cfg.sd) - Phi((m - 0.5 - mu) / cfg.sd);
  let tot = 0;
  for (let m = -60; m <= 60; m++) {
    let p = base(m);
    if (cfg.keyNumbers) {
      const a = Math.abs(m);
      const smooth0 = Phi((a + 0.5) / cfg.sd) - Phi((a - 0.5) / cfg.sd);
      if (NFL_KEYS[a] != null) p *= (NFL_KEYS[a] / (a === 0 ? 1 : 2)) / smooth0;
    }
    out.set(m, p); tot += p;
  }
  for (const [m, p] of out) out.set(m, p / tot);
  return out;
}
const pois = (lam, n) => { let p = Math.exp(-lam); for (let i = 1; i <= n; i++) p *= lam / i; return p; };
// NHL: regulation scores from Poisson, ties inflated to NHL_TIE, OT/SO adds one goal for the winner (50/50).
function hockeyDist(lNy, lOpp) {
  const reg = [];
  let tie = 0;
  for (let a = 0; a <= 12; a++) for (let b = 0; b <= 12; b++) { const p = pois(lNy, a) * pois(lOpp, b); reg.push([a, b, p]); if (a === b) tie += p; }
  const scaleTie = NHL_TIE / tie, scaleOther = (1 - NHL_TIE) / (1 - tie);
  const out = [];
  for (const [a, b, p] of reg) {
    if (a === b) { out.push([a + 1, b, (p * scaleTie) / 2]); out.push([a, b + 1, (p * scaleTie) / 2]); }
    else out.push([a, b, p * scaleOther]);
  }
  return out;
}

// Projection from New York's side, blended with the market when a line is posted.
export function project(fit, cfg, ny, opp, home, odds, neutral = false) {
  if (!(ny in fit.r) || !(opp in fit.r)) return null;
  const h = neutral ? 0 : home ? cfg.hfa : -cfg.hfa;
  const mMargin = fit.r[ny] - fit.r[opp] + h;
  const mTotal = 2 * fit.avg + fit.off[ny] - fit.def[opp] + fit.off[opp] - fit.def[ny];
  const early = Math.min(fit.played[ny] || 0, fit.played[opp] || 0) < cfg.early;
  const w = early ? EARLY_MARKET : cfg.market;
  const fair = fairProbs(odds?.ml, odds?.oppMl);
  const out = { model: { margin: mMargin, total: mTotal }, marketWeight: w };

  if (cfg.poisson) {
    const total = odds?.total != null ? w * odds.total + (1 - w) * mTotal : mTotal;
    const lam = (m) => [Math.max(0.6, (total + m) / 2), Math.max(0.6, (total - m) / 2)];
    const dist = (m) => hockeyDist(...lam(m));
    const winOf = (d) => d.reduce((s, [a, b, p]) => s + (a > b ? p : 0), 0);
    let win = winOf(dist(mMargin));
    if (fair) win = w * fair[0] + (1 - w) * win;
    // Find the goal margin that gives the blended win chance, so the score and totals agree with it.
    let lo = -3, hi = 3;
    for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; (winOf(dist(mid)) < win ? (lo = mid) : (hi = mid)); }
    const margin = (lo + hi) / 2, d = dist(margin);
    Object.assign(out, { margin, total, win, nyPts: (total + margin) / 2, oppPts: (total - margin) / 2,
      overProb: (L) => d.reduce((s, [a, b, p]) => s + (a + b > L ? p : 0), 0), underProb: (L) => d.reduce((s, [a, b, p]) => s + (a + b < L ? p : 0), 0) });
    return out;
  }
  const margin = odds?.spread != null ? w * -odds.spread + (1 - w) * mMargin : mMargin;
  const total = odds?.total != null ? w * odds.total + (1 - w) * mTotal : mTotal;
  const dist = marginDist(margin, cfg);
  const winOf = (d) => { let w2 = 0, tie = 0; for (const [m, p] of d) { if (m > 0) w2 += p; if (m === 0) tie += p; } return w2 + tie / 2; };
  // Win chance: blend our ratings' chance with the moneyline's fair chance directly. (Turning the spread into a
  // win chance with a fixed curve disagrees with moneylines on underdogs, which made every dog look like value.)
  const win = fair ? w * fair[0] + (1 - w) * winOf(marginDist(mMargin, cfg)) : winOf(dist);
  Object.assign(out, { margin, total, win, nyPts: (total + margin) / 2, oppPts: (total - margin) / 2,
    coverProb: (line) => { let c = 0, push = 0; for (const [m, p] of dist) { const x = m + line; if (x > 0) c += p; else if (x === 0) push += p; } return { cover: c, push, lose: 1 - c - push }; } });
  return out;
}

// Compares a projection with the line. odds.spread and odds.ml are from New York's side.
export function compare(p, odds, cfg) {
  if (!p || !odds) return null;
  const out = {};
  if (odds.spread != null && !cfg.poisson) {
    const edge = p.margin + odds.spread; // > 0: New York covers by this much
    let lean = null, ev = null;
    if (cfg.keyNumbers) {
      const c = p.coverProb(odds.spread), d = 1 + 100 / 110;
      const evNy = c.cover * (d - 1) - c.lose, evOpp = c.lose * (d - 1) - c.cover;
      ev = Math.max(evNy, evOpp);
      if (ev >= cfg.spreadEV) lean = evNy > evOpp ? 'ny' : 'opp';
      out.spread = { line: odds.spread, edge, lean, ev, cover: c.cover, push: c.push };
    } else {
      if (Math.abs(edge) >= cfg.spreadEdge) lean = edge > 0 ? 'ny' : 'opp';
      out.spread = { line: odds.spread, edge, lean };
    }
  }
  if (odds.total != null) {
    const edge = p.total - odds.total;
    const out2 = { line: odds.total, edge, lean: Math.abs(edge) >= cfg.totalEdge ? (edge > 0 ? 'over' : 'under') : null };
    if (p.overProb) { out2.over = p.overProb(odds.total); out2.under = p.underProb(odds.total); }
    out.total = out2;
  }
  const fair = fairProbs(odds.ml, odds.oppMl);
  if (fair) {
    const edge = p.win - fair[0];
    const side = edge > 0 ? 'ny' : 'opp';
    const price = side === 'ny' ? odds.ml : odds.oppMl;
    const prob = side === 'ny' ? p.win : 1 - p.win;
    const ev = prob * toDec(price) - 1;
    const need = price >= 200 ? ML_EDGE_LONGSHOT : ML_EDGE;
    out.ml = { ml: odds.ml, oppMl: odds.oppMl, market: fair[0], edge, ev, lean: Math.abs(edge) >= need && ev >= ML_EV ? side : null };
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
  const record = { spread: [0, 0, 0], total: [0, 0, 0], ml: [0, 0, 0], units: { spread: 0, total: 0, ml: 0 }, picks: [] };
  // Profit in units of 1 risked: spreads and totals at -110, moneylines at the price of the side we leaned.
  const tally = (k, r, dec = 1 + 100 / 110) => { record[k][r === 'W' ? 0 : r === 'L' ? 1 : 2]++; record.units[k] += r === 'W' ? dec - 1 : r === 'L' ? -1 : 0; };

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
      const fit = fitRatings(all, cfg);
      const p = project(fit, cfg, me, g.opponentAbbr, g.home, g.odds);
      if (p) {
        const cmp = compare(p, g.odds, cfg) || {};
        upcoming.push({
          team: t.key, league: t.league, gameId: g.id, date: g.date, home: g.home, opponent: g.opponent, opponentAbbr: g.opponentAbbr, provider: g.odds?.provider || '',
          proj: { nyPts: round(p.nyPts), oppPts: round(p.oppPts), margin: round(p.margin), total: round(p.total), win: round(p.win, 3),
            model: { margin: round(p.model.margin), total: round(p.model.total) }, marketWeight: p.marketWeight },
          spread: cmp.spread ? { line: cmp.spread.line, edge: round(cmp.spread.edge), lean: cmp.spread.lean, ev: cmp.spread.ev != null ? round(cmp.spread.ev, 3) : null, cover: cmp.spread.cover != null ? round(cmp.spread.cover, 3) : null, push: cmp.spread.push != null ? round(cmp.spread.push, 3) : null } : null,
          total: cmp.total ? { line: cmp.total.line, edge: round(cmp.total.edge, 2), lean: cmp.total.lean, over: cmp.total.over != null ? round(cmp.total.over, 3) : null } : null,
          ml: cmp.ml ? { ml: cmp.ml.ml, oppMl: cmp.ml.oppMl, market: round(cmp.ml.market, 3), edge: round(cmp.ml.edge, 3), ev: round(cmp.ml.ev, 3), lean: cmp.ml.lean } : null,
        });
      }
    }

    // Walk-forward record on finished games with a line
    for (const r of info.results || []) {
      if (!r.odds || r.us === '' || r.them === '') continue;
      const before = all.filter((x) => x[0] < r.date);
      if (before.length < MIN_GAMES) continue;
      const p = project(fitRatings(before, cfg), cfg, me, r.opponentAbbr, r.home, r.odds);
      const cmp = compare(p, r.odds, cfg);
      if (!cmp) continue;
      const res = grade(cmp, Number(r.us), Number(r.them));
      for (const k of Object.keys(res)) tally(k, res[k], k === 'ml' ? toDec(cmp.ml.lean === 'ny' ? cmp.ml.ml : cmp.ml.oppMl) : undefined);
      if (Object.keys(res).length) record.picks.push({ team: t.key, date: r.date, opponentAbbr: r.opponentAbbr, home: r.home, score: `${r.us}-${r.them}`,
        spread: cmp.spread?.lean ? { line: cmp.spread.line, lean: cmp.spread.lean, result: res.spread } : null,
        total: cmp.total?.lean ? { line: cmp.total.line, lean: cmp.total.lean, result: res.total } : null,
        ml: cmp.ml?.lean ? { lean: cmp.ml.lean, result: res.ml } : null });
    }
  }
  for (const k of Object.keys(record.units)) record.units[k] = round(record.units[k], 2);
  record.picks.sort((a, b) => b.date.localeCompare(a.date));
  record.picks = record.picks.slice(0, 40);
  upcoming.sort((a, b) => a.date.localeCompare(b.date));
  const at = fresh ? stored.at : new Date().toISOString();
  return {
    data: { updatedAt: new Date().toISOString(), gamesAt: at, counts: Object.fromEntries(Object.entries(games).map(([k, v]) => [k, v.length])), upcoming, record },
    store: { at, games },
  };
}
