// Touchdown scorer odds and advanced metrics for the Giants, Jets and Bills.
//
// 1. Plays. Every completed game of theirs this season is read once from ESPN's game summary (play-by-play)
//    and stored compactly: each carry and each target with the offense, the player, yards to the end zone,
//    yards gained and whether it scored. Both offenses in each game are kept, which gives a pool of several
//    thousand plays to learn from.
// 2. Expected touchdowns (xTD). From that pool we fit how often a carry, and separately a target, scores from
//    each distance (a logistic curve on the log of yards to go). A player's xTD is the sum of those chances
//    over his carries and targets: what an average player would have scored with the same chances.
// 3. Anytime TD chance for the next game. Expected TDs per game, mostly from xTD (TDs per game regress hard
//    toward xTD), weighted toward recent games, scaled by how many points Vegas expects the team to score
//    versus its season average. Chance of 1+ TD = 1 - e^-λ (Poisson). Fair odds have no vig in them; a
//    sportsbook's price has to beat them to be a value bet.

const ESPN = 'https://site.api.espn.com/apis/site/v2/sports/football/nfl';
const NEW_GAMES_PER_RUN = 60;
// Bump when parseGame changes, so games stored by an older version are read again.
const PARSE_VERSION = 2;
const SKILL = new Set(['RB', 'WR', 'TE', 'QB', 'FB']);

const normName = (s = '') => s.toLowerCase().replace(/[^a-z]/g, '');
// Keys that match play-by-play names like "T.Tracy Jr." or "A.St. Brown" to "Tyrone Tracy Jr." / "Amon-Ra St. Brown".
export function nameKeys(full = '', short = '') {
  const keys = new Set();
  if (short) keys.add(normName(short));
  const parts = full.trim().split(/\s+/);
  if (parts.length >= 2) {
    const rest = parts.slice(1).join(' ');
    const first = parts[0].replace(/[^A-Za-z]/g, '');
    keys.add(normName(first.slice(0, 1) + rest));
    keys.add(normName(first.slice(0, 2) + rest));
    keys.add(normName(first.slice(0, 1) + rest.replace(/\s+(Jr|Sr|II|III|IV)\.?$/i, '')));
  }
  keys.delete('');
  return [...keys];
}
const NAME = "([A-Z][a-z]{0,2}\\.\\s?(?:St\\.\\s?|Mc|Mac|O')?[A-Z][A-Za-z'-]+(?:\\s(?:Jr|Sr|II|III|IV)\\.?)?)";
const RUSH_RE = new RegExp(`^${NAME}\\s+(?:up the middle|left|right|scrambles|kneels|to |for |rushed|reverse|direct snap)`);
const TARGET_RE = new RegExp(`pass(?:\\s+(?:short|deep|incomplete))*(?:\\s+(?:left|right|middle))?\\s+(?:to|intended for)\\s+${NAME}`);

// A few scores come through only as a summary line: "Josh Allen 1 Yd Run (Tyler Bass Kick)".
const SUMMARY_RE = /^([A-Z][\w.'-]+(?: [A-Z][\w.'-]+){1,3}) \d+ Yds? (?:run|pass from)\b/i;

// The play as it stood: after an overturned call only the corrected version counts, and the two-point try that
// ESPN adds to the end of a touchdown is a separate play.
export const finalText = (t = '') => {
  const m = [...t.matchAll(/play was REVERSED\.?\s*/g)].pop();
  return (m ? t.slice(m.index + m[0].length) : t).replace(/\s*TWO-POINT CONVERSION ATTEMPT[\s\S]*$/i, '');
};
// Strip what comes before the ball carrier or passer: the clock and formation in parentheses, linemen who report as
// eligible, and direct snaps. "(13:52) (Shotgun) B.Smith reported in as eligible.  S.Barkley left ..." → "S.Barkley left ..."
const LEAD = /^\s*(?:\([^)]*\)|[A-Z][A-Za-z.'\s-]{1,30}? (?:and [A-Z][A-Za-z.'\s-]{1,30}? )?reported in as eligible\.|Direct snap to [A-Z][A-Za-z.'\s-]{1,30}?\.(?=\s))\s*/;
export const clean = (t) => { let s = t; for (let i = 0; i < 6 && LEAD.test(s); i++) s = s.replace(LEAD, ''); return s.trim(); };

export function parseGame(json) {
  const comp = json.header?.competitions?.[0];
  if (!comp || comp.status?.type?.completed === false) return null;
  const teams = {};
  for (const c of comp.competitors || []) teams[String(c.team?.id)] = { abbr: c.team?.abbreviation, home: c.homeAway === 'home', score: Number(c.score) || 0 };
  // Short names from the box score ("W. Robinson") let us match play text ("W.Robinson") to an athlete.
  const lookup = {};
  const players = {};
  for (const side of json.boxscore?.players || []) {
    const abbr = side.team?.abbreviation;
    for (const g of side.statistics || []) for (const a of g.athletes || []) {
      const ath = a.athlete || {};
      if (!ath.id) continue;
      players[ath.id] = [ath.displayName || ath.shortName, abbr];
      for (const k of [normName(ath.displayName), ...nameKeys(ath.displayName || '', ath.shortName || '')]) lookup[`${abbr}|${k}`] = String(ath.id);
    }
  }
  const events = [];
  let seen = 0;
  for (const d of json.drives?.previous || []) {
    const offense = d.team?.abbreviation;
    for (const p of d.plays || []) {
      seen++;
      const type = p.type?.text || '';
      const raw = p.text || '';
      if (/NO PLAY/.test(raw) || /Penalty|Kickoff|Punt|Field Goal|Extra Point|Timeout|End of|Kneel|Two-point/i.test(type)) continue;
      const ytg = Number(p.start?.yardsToEndzone);
      if (!Number.isFinite(ytg) || ytg <= 0 || ytg > 99) continue;
      const off = p.start?.team?.id ? teams[String(p.start.team.id)]?.abbr || offense : offense;
      const played = finalText(raw);
      const text = clean(played);
      // ESPN files a carry or catch that ends in a fumble under the fumble, so read those from the text.
      const fumble = /^Fumble/i.test(type) && !/\bsacked\b/.test(text);
      const isPass = (/^Pass|Passing Touchdown|Interception/i.test(type) && !/Sack/i.test(type)) || (fumble && TARGET_RE.test(text));
      const isRush = !isPass && (/^Rush|Rushing Touchdown/i.test(type) || fumble);
      let who = null, kind = null;
      if (isRush) { who = text.match(RUSH_RE)?.[1]; kind = 'r'; if (/kneels/.test(text)) continue; }
      else if (isPass) { who = text.match(TARGET_RE)?.[1]; kind = 't'; }
      const summary = !who && /(?:Rushing|Passing) Touchdown/i.test(type) ? text.match(SUMMARY_RE)?.[1] : null;
      who ||= summary;
      if (!who) continue;
      const id = lookup[`${off}|${normName(who)}`] || `n:${off}:${normName(who)}`;
      if (id.startsWith('n:')) players[id] ||= [who, off];
      const td = (summary || /TOUCHDOWN/.test(played)) && !/NULLIFIED/i.test(played) && !/INTERCEPTED|FUMBLES/.test(played) ? 1 : 0;
      const caught = kind === 't' ? (/Reception|Passing Touchdown/i.test(type) || (fumble && !/pass (?:\w+ )*incomplete/.test(text)) ? 1 : 0) : 0;
      events.push([off, id, kind, ytg, Number(p.statYardage) || 0, td, caught]);
    }
  }
  return { date: comp.date || json.header?.gameDate || '', teams: Object.values(teams), events, players, seen };
}

// Logistic fit of P(TD) on ln(yards to go), by Newton's method.
export function fitCurve(rows) {
  let a = -1, b = -1;
  for (let it = 0; it < 30; it++) {
    let g0 = 0, g1 = 0, h00 = 0, h01 = 0, h11 = 0;
    for (const [x, y] of rows) {
      const z = Math.log(x);
      const p = 1 / (1 + Math.exp(-(a + b * z)));
      const w = p * (1 - p);
      g0 += y - p; g1 += (y - p) * z; h00 += w; h01 += w * z; h11 += w * z * z;
    }
    // A little ridge keeps the fit sane on small samples; steps are capped so it can't run away.
    const L = 0.5;
    g0 -= L * (a + 1); g1 -= L * (b + 1); h00 += L; h11 += L;
    const det = h00 * h11 - h01 * h01;
    if (!det) break;
    const da = (h11 * g0 - h01 * g1) / det, db = (h00 * g1 - h01 * g0) / det;
    a += Math.max(-2, Math.min(2, da)); b += Math.max(-2, Math.min(2, db));
  }
  return [a, b];
}
const curve = ([a, b], ytg) => 1 / (1 + Math.exp(-(a + b * Math.log(ytg))));

const americanFair = (p) => (p <= 0 || p >= 1 ? null : p >= 0.5 ? Math.round((-100 * p) / (1 - p)) : Math.round((100 * (1 - p)) / p));
const r2 = (x, d = 2) => Math.round(x * 10 ** d) / 10 ** d;

export async function touchdowns(teams, teamOut, stored, { fetchJSON, attempt }) {
  const nfl = teams.filter((t) => t.espnLeague === 'nfl');
  const wanted = new Set(nfl.flatMap((t) => teamOut[t.key]?.playedIds || []));
  const games = {};
  if (stored?.v === PARSE_VERSION) for (const [id, g] of Object.entries(stored.games || {})) if (wanted.has(id)) games[id] = g;
  const missing = [...wanted].filter((id) => !games[id]).slice(0, NEW_GAMES_PER_RUN);
  let parsedPlays = 0;
  for (let i = 0; i < missing.length; i += 4) {
    const batch = await Promise.all(missing.slice(i, i + 4).map((id) => attempt(`td summary ${id}`, () => fetchJSON(`${ESPN}/summary?event=${id}`))));
    batch.forEach((json, j) => {
      const g = json && parseGame(json);
      if (g && g.events.length > 40) { games[missing[j + i]] = g; parsedPlays += g.seen; }
    });
  }

  const all = Object.values(games).flatMap((g) => g.events);
  const fitR = fitCurve(all.filter((e) => e[2] === 'r').map((e) => [e[3], e[5]]));
  const fitT = fitCurve(all.filter((e) => e[2] === 't').map((e) => [e[3], e[5]]));
  const xOf = (e) => curve(e[2] === 'r' ? fitR : fitT, e[3]);

  const out = {};
  for (const t of nfl) {
    const info = teamOut[t.key] || {};
    const abbr = info.abbr || t.espn?.toUpperCase();
    const mine = Object.entries(games).filter(([, g]) => g.teams.some((x) => x.abbr === abbr)).sort((a, b) => a[1].date.localeCompare(b[1].date));
    if (!mine.length) { console.log(`  touchdowns: no games for ${t.key} (${abbr}); played ids ${(info.playedIds || []).length}`); continue; }
    const roster = new Map((info.roster || []).map((p) => [String(p.id), p]));
    const rosterByName = new Map();
    for (const p of info.roster || []) for (const k of [normName(p.name), ...nameKeys(p.name)]) if (!rosterByName.has(k)) rosterByName.set(k, p);
    const pts = mine.map(([, g]) => g.teams.find((x) => x.abbr === abbr)?.score || 0);
    const avgPts = pts.reduce((s, x) => s + x, 0) / pts.length;
    const team = { car: 0, tgt: 0, rz: 0 };
    const P = {};
    const lastIds = new Set();
    mine.forEach(([gid, g], gi) => {
      for (const e of g.events) {
        if (e[0] !== abbr) continue;
        const [, rawId, kind, ytg, yds, td, caught] = e;
        const name = g.players[rawId]?.[0] || rawId;
        // One player can show up under his ESPN id in some games and under his play-by-play name in others;
        // tie both to the roster entry so his numbers aren't split.
        const rr = roster.get(String(rawId)) || rosterByName.get(normName(name)) || (String(rawId).startsWith('n:') ? rosterByName.get(String(rawId).split(':')[2]) : null);
        const id = rr ? String(rr.id) : rawId;
        const p = (P[id] ||= { id, name, games: new Set(), car: 0, tgt: 0, rec: 0, ryd: 0, recyd: 0, rtd: 0, rectd: 0, xr: 0, xt: 0, rz: 0, i10: 0, i5: 0, exp: 0, byGame: {} });
        p.games.add(gid);
        const x = xOf(e);
        p.byGame[gid] = (p.byGame[gid] || 0) + x;
        if (kind === 'r') { p.car++; team.car++; p.ryd += yds; p.rtd += td; p.xr += x; if (yds >= 10) p.exp++; }
        else { p.tgt++; team.tgt++; p.rec += caught; if (caught) p.recyd += yds; p.rectd += td; p.xt += x; if (caught && yds >= 20) p.exp++; }
        if (ytg <= 20) { p.rz++; team.rz++; }
        if (ytg <= 10) p.i10++;
        if (ytg <= 5) p.i5++;
        if (gi === mine.length - 1) lastIds.add(id);
      }
    });

    const ng = info.nextGame && info.nextGame.state !== 'post' ? info.nextGame : null;
    const odds = ng?.odds;
    const implied = odds?.total != null && odds?.spread != null ? (odds.total - odds.spread) / 2 : null;
    const scale = implied && avgPts ? Math.min(1.5, Math.max(0.6, implied / avgPts)) : 1;
    const recentIds = mine.slice(-4).map(([id]) => id);

    const players = Object.values(P).map((p) => {
      const r = roster.get(String(p.id)) || rosterByName.get(normName(p.name)) || rosterByName.get(String(p.id).startsWith('n:') ? String(p.id).split(':')[2] : '');
      const pos = r?.pos || '';
      const status = r?.status || '';
      const g = p.games.size;
      const xtd = p.xr + p.xt, td = p.rtd + p.rectd;
      const recentX = recentIds.reduce((s, id) => s + (p.byGame[id] || 0), 0) / Math.max(1, recentIds.length);
      const seasonX = xtd / Math.max(1, mine.length);
      const lambda0 = 0.75 * (0.6 * recentX + 0.4 * seasonX) + 0.25 * (td / Math.max(1, mine.length));
      const out = (status && /out|injured reserve|ir\b|suspend/i.test(status)) || !r;
      // Active = used in the last game. Quarterbacks get four games, so a backup who takes over still shows up.
      const active = !out && (lastIds.has(p.id) || (pos === 'QB' && recentIds.some((id) => p.byGame[id])));
      const lambda = lambda0 * scale;
      const any = 1 - Math.exp(-lambda);
      return {
        id: p.id, name: r?.name || p.name, pos, status, g, car: p.car, tgt: p.tgt, rec: p.rec, ryd: p.ryd, recyd: p.recyd, rtd: p.rtd, rectd: p.rectd, td,
        xtd: r2(xtd), xr: r2(p.xr), xt: r2(p.xt), tdoe: r2(td - xtd), rz: p.rz, i10: p.i10, i5: p.i5, exp: p.exp,
        carShare: r2(team.car ? p.car / team.car : 0, 3), tgtShare: r2(team.tgt ? p.tgt / team.tgt : 0, 3), rzShare: r2(team.rz ? p.rz / team.rz : 0, 3),
        ypc: p.car ? r2(p.ryd / p.car, 1) : null, ypt: p.tgt ? r2(p.recyd / p.tgt, 1) : null, catchPct: p.tgt ? r2(p.rec / p.tgt, 3) : null,
        xtdPerGame: r2(seasonX, 3), recentXtd: r2(recentX, 3),
        proj: ng && active && lambda > 0.02 ? { lambda: r2(lambda, 3), any: r2(any, 3), anyOdds: americanFair(any), two: r2(1 - Math.exp(-lambda) * (1 + lambda), 3) } : null,
      };
    }).filter((p) => (p.car + p.tgt >= 8 || p.td) && (SKILL.has(p.pos) || !p.pos))
      .sort((a, b) => (b.proj?.any || 0) - (a.proj?.any || 0) || b.xtd - a.xtd);

    out[t.key] = {
      abbr, games: mine.length, avgPts: r2(avgPts, 1),
      next: ng ? { date: ng.date, home: ng.home, opponent: ng.opponent, opponentAbbr: ng.opponentAbbr, implied: implied != null ? r2(implied, 1) : null, total: odds?.total ?? null, spread: odds?.spread ?? null } : null,
      team: { car: team.car, tgt: team.tgt, rz: team.rz },
      players: players.slice(0, 14),
    };
  }

  const totals = { r: all.filter((e) => e[2] === 'r'), t: all.filter((e) => e[2] === 't') };
  return {
    data: {
      updatedAt: new Date().toISOString(),
      games: Object.keys(games).length,
      pool: { carries: totals.r.length, targets: totals.t.length, rushTD: totals.r.reduce((s, e) => s + e[5], 0), recTD: totals.t.reduce((s, e) => s + e[5], 0) },
      curve: {
        rush: [1, 2, 3, 5, 10, 20, 50].map((y) => [y, r2(curve(fitR, y), 3)]),
        target: [1, 2, 3, 5, 10, 20, 50].map((y) => [y, r2(curve(fitT, y), 3)]),
      },
      teams: out,
    },
    store: { v: PARSE_VERSION, at: new Date().toISOString(), games },
    detail: Object.entries(out).map(([k, v]) => `  ${k} (${v.games} g, implied ${v.next?.implied ?? '—'} vs avg ${v.avgPts}): ` + v.players.slice(0, 6).map((p) => `${p.name} ${p.pos || '?'} td ${p.td} xtd ${p.xtd} car ${p.car} tgt ${p.tgt} rz ${p.rz}${p.proj ? ` any ${Math.round(p.proj.any * 100)}% ${p.proj.anyOdds}` : ' (no proj)'}`).join(' | ')).join('\n'),
    log: `touchdowns: ${Object.keys(games).length} games (${missing.length} fetched, ${parsedPlays} plays read), pool ${totals.r.length} carries / ${totals.t.length} targets, rush TD@1yd ${r2(curve(fitR, 1), 3)} @10 ${r2(curve(fitR, 10), 3)}, target TD@5 ${r2(curve(fitT, 5), 3)} @20 ${r2(curve(fitT, 20), 3)}`,
  };
}
