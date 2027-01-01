#!/usr/bin/env node
// Builds sports/data/feed.json: news from ESPN, Google News and team RSS feeds,
// beat-reporter posts (X, Bluesky, author RSS), plus records, schedules, rosters
// and roster moves for the seven NY teams.
// X posts need an API bearer token in the X_BEARER_TOKEN env var; without it X is skipped.
// Runs every 5 minutes in GitHub Actions (see .github/workflows/sports-update.yml).
// No dependencies: Node 18+ (global fetch).

import { projector } from './projector.mjs';
import { touchdowns } from './touchdowns.mjs';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { ESPN, espnRoster, espnNews, gameSummary, parseOdds } from '../sports/js/espn.mjs';
import { college } from './college.mjs';
import { gameInjuries } from './game-injuries.mjs';
import { cleanNews } from './news-quality.mjs';
import {
  classify, flattenReporters, buildXQueries, xSearchUrl, parseXSearch,
  bskyFeedUrl, parseBskyFeed, teamsForPost, mergePosts,
} from '../sports/js/insiders.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = path.join(ROOT, 'sports', 'data');
const FEED_PATH = path.join(DATA_DIR, 'feed.json');

const MAX_NEWS = 400;
const MAX_MOVES = 300;
const NEWS_MAX_AGE_DAYS = 21;
const MAX_INSIDERS = 600;
const RESULTS_KEPT = 10;
const LINE_BACKFILL_PER_RUN = 3;
const INSIDER_MAX_AGE_DAYS = 4;
const REPORTER_CHECK_HOURS = 24;
const STALE_REPORTER_DAYS = 30;

// ───────────────────────── helpers ─────────────────────────

async function fetchText(url, { timeout = 15000, headers = {} } = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; NYSportsBar/1.0)', accept: '*/*', ...headers },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}${res.status === 400 ? `: ${(await res.text()).slice(0, 200)}` : ''}`);
    return await res.text();
  } finally {
    clearTimeout(t);
  }
}

const fetchJSON = async (url, opts) => JSON.parse(await fetchText(url, opts));

const errors = [];
async function attempt(label, fn, fallback = null) {
  try {
    return await fn();
  } catch (err) {
    errors.push(`${label}: ${err.message}`);
    return fallback;
  }
}

function decodeEntities(s = '') {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#039;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

const stripTags = (s = '') => decodeEntities(decodeEntities(s).replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

function tag(xml, name) {
  const m = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i'));
  return m ? m[1] : '';
}
function attr(xml, name, attribute) {
  const m = xml.match(new RegExp(`<${name}\\s[^>]*${attribute}="([^"]+)"`, 'i'));
  return m ? decodeEntities(m[1]) : '';
}

const truncate = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);
const normTitle = (t) => t.toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim().slice(0, 90);
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
// Dates more than a day ahead are feed mistakes (one showed up as June 2027); treat them as "now" so they
// can't sit at the top forever or show a future date.
const isoOrNull = (d) => { const t = Date.parse(d); if (Number.isNaN(t)) return null; return new Date(t > Date.now() + 864e5 ? Date.now() : t).toISOString(); };

// ───────────────────────── RSS / Atom ─────────────────────────

// Feed titles like "New York Giants News, Scores, Stats & Standings | New York Post" → "New York Post".
const cleanSource = (s = '') => s.split(/\s+[|–—]\s+/).pop().trim();

export function parseFeed(xml, fallbackSource = '') {
  const channelTitle = cleanSource(stripTags(tag(xml.split(/<(item|entry)[\s>]/i)[0], 'title'))) || fallbackSource;
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) || [];
  return blocks.map((b) => {
    let title = stripTags(tag(b, 'title'));
    let source = stripTags(tag(b, 'source')) || channelTitle;
    // Google News appends " - Publisher" to titles.
    if (source && title.endsWith(` - ${source}`)) title = title.slice(0, -(source.length + 3));
    const link = stripTags(tag(b, 'link')) || attr(b, 'link', 'href');
    const rawSummary = tag(b, 'description') || tag(b, 'summary') || tag(b, 'content');
    const image =
      attr(b, 'media:content', 'url') || attr(b, 'media:thumbnail', 'url') ||
      attr(b, 'enclosure', 'url') || (decodeEntities(rawSummary).match(/<img[^>]+src="([^"]+)"/i) || [])[1] || '';
    let summary = stripTags(rawSummary);
    if (summary.startsWith(title)) summary = summary.slice(title.length).trim();
    return {
      title,
      url: link,
      summary: truncate(summary, 260),
      source: source || hostOf(link),
      author: stripTags(tag(b, 'dc:creator') || tag(tag(b, 'author'), 'name')),
      published: isoOrNull(tag(b, 'pubDate') || tag(b, 'published') || tag(b, 'updated') || tag(b, 'dc:date')),
      image: /^https?:/.test(image) ? image : '',
    };
  }).filter((i) => i.title && i.url);
}

// ───────────────────────── ESPN ─────────────────────────

// ───────────────────────── official rosters ─────────────────────────
// ESPN's MLB roster leaves out the 60-day IL and its NHL rosters lag AHL call-ups and send-downs,
// so those leagues use the league's own roster. ESPN injury designations are carried over by name.

const nameKey = (n) => String(n || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[^a-z ]/g, '').replace(/\b(jr|sr|ii|iii|iv|v)\b/g, '').replace(/\s+/g, ' ').trim();

const MLB_GROUPS = { Pitcher: 'Pitchers', 'Two-Way Player': 'Pitchers', Catcher: 'Catchers', Infielder: 'Infielders', Outfielder: 'Outfielders', Hitter: 'Infielders' };

async function mlbRoster(team) {
  const json = await fetchJSON(`https://statsapi.mlb.com/api/v1/teams/${team.mlbId}/roster?rosterType=40Man`);
  return (json.roster || []).map((r) => {
    const status = r.status?.description || '';
    const injured = /injur/i.test(status);
    return {
      id: `mlb-${r.person.id}`,
      name: r.person.fullName,
      jersey: r.jerseyNumber || '',
      pos: r.position?.abbreviation || '',
      group: injured ? 'Injured List' : MLB_GROUPS[r.position?.type] || 'Roster',
      age: null,
      headshot: `https://img.mlbstatic.com/mlb-photos/image/upload/w_120,q_auto:best/v1/people/${r.person.id}/headshot/67/current`,
      status: /^active$/i.test(status) ? '' : status,
    };
  });
}

async function nhlRoster(team) {
  const json = await fetchJSON(`https://api-web.nhle.com/v1/roster/${team.nhl}/current`);
  const group = (list, label) => (list || []).map((p) => ({
    id: `nhl-${p.id}`,
    name: `${p.firstName?.default || ''} ${p.lastName?.default || ''}`.trim(),
    jersey: p.sweaterNumber != null ? String(p.sweaterNumber) : '',
    pos: p.positionCode || '',
    group: label,
    age: null,
    headshot: p.headshot || '',
    status: '',
  }));
  return [...group(json.forwards, 'Forwards'), ...group(json.defensemen, 'Defense'), ...group(json.goalies, 'Goalies')];
}

async function officialRoster(team, espnList) {
  const load = team.mlbId ? mlbRoster : team.nhl ? nhlRoster : null;
  if (!load) return null;
  const list = await attempt(`${team.key} official roster`, () => load(team));
  if (!list?.length) return null;
  const injuries = new Map(espnList.filter((p) => p.status).map((p) => [nameKey(p.name), p.status]));
  return list.map((p) => ({ ...p, status: p.status || injuries.get(nameKey(p.name)) || '' }));
}

// ───────────────────────── futures ─────────────────────────
// ESPN's core API lists every futures market for a season (championship, conference, division,
// player awards) as rows of { team|athlete $ref, value: "+500" }. We keep markets with a NY
// team or player in them, plus the top of each championship board.

const CORE = 'https://sports.core.api.espn.com/v2/sports';
const FUTURES_TTL_MS = 30 * 60e3;
const americanToProb = (s) => { const n = Number(String(s).replace('+', '')); return !Number.isFinite(n) || !n ? 0 : n > 0 ? 100 / (n + 100) : -n / (-n + 100); };
const MARKET_ORDER = { winLeague: 0, winConference: 1, winDivision: 2 };

async function leagueFutures(sport, league, nyTeams, teamOut) {
  const year = Math.max(...nyTeams.map((t) => teamOut[t.key]?.seasonYear || 0));
  if (!year) return null;
  // Once every NY team in a league is done for the season (no game, or only next season's spring
  // training / preseason months away), show next season's board.
  const done = nyTeams.every((t) => { const g = teamOut[t.key]?.nextGame; return !g || Date.parse(g.date) - Date.now() > 60 * 864e5; });
  const season = done ? year + 1 : year;
  const list = await fetchJSON(`${CORE}/${sport}/leagues/${league}/seasons/${season}/futures?limit=100`);
  if (!list.items?.length) return { season, markets: [] };
  const teamList = await fetchJSON(`${ESPN}/${sport}/${league}/teams`);
  const names = new Map((teamList.sports?.[0]?.leagues?.[0]?.teams || []).map(({ team }) => [String(team.id), { name: team.displayName, abbr: team.abbreviation }]));
  const nyTeamIds = new Map(nyTeams.map((t) => [String(teamOut[t.key]?.espnId), t.key]));
  const nyPlayers = new Map(nyTeams.flatMap((t) => Object.entries(teamOut[t.key]?.espnPlayers || {}).map(([id, name]) => [id, { name, teamKey: t.key }])));

  const markets = [];
  for (const item of list.items) {
    const book = item.futures?.[0];
    if (!book?.books?.length) continue;
    const rows = book.books.map((b) => {
      const ref = b.team?.$ref || b.athlete?.$ref || '';
      const id = (ref.match(/\/(?:teams|athletes)\/(\d+)/) || [])[1];
      return { id, kind: b.team ? 'team' : 'player', odds: String(b.value), prob: americanToProb(b.value) };
    }).filter((r) => r.id).sort((a, b) => b.prob - a.prob);
    const kind = rows[0]?.kind;
    const ny = rows.map((r, i) => ({ ...r, rank: i + 1 })).flatMap((r) => {
      if (kind === 'team' && nyTeamIds.has(r.id)) return [{ teamKey: nyTeamIds.get(r.id), name: names.get(r.id)?.name, odds: r.odds, prob: r.prob, rank: r.rank }];
      if (kind === 'player' && nyPlayers.has(r.id)) return [{ ...nyPlayers.get(r.id), odds: r.odds, prob: r.prob, rank: r.rank }];
      return [];
    });
    if (!ny.length) continue;
    markets.push({
      seenAt: new Date().toISOString(),
      id: String(item.id), name: (item.displayName || item.name || '').replace(/^(NFL|NBA|NHL|MLB|WNBA)\s*-\s*/, ''), kind,
      type: item.type || '', provider: book.provider?.name || 'Sportsbook', size: rows.length, ny,
      // The full board only for championship-level team markets; player boards would need a lookup per name.
      top: kind === 'team' && item.type === 'winLeague' ? rows.slice(0, 10).map((r) => ({ ...names.get(r.id), teamKey: nyTeamIds.get(r.id) || null, odds: r.odds, prob: r.prob })) : [],
    });
  }
  markets.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'team' ? -1 : 1) || (MARKET_ORDER[a.type] ?? 3) - (MARKET_ORDER[b.type] ?? 3));
  return { season, markets };
}

// ESPN's futures list for a season comes back incomplete at times (a market present one hour,
// missing the next), so markets seen in the last day are kept until they reappear.
const FUTURES_KEEP_MS = 24 * 3600e3;
function mergeMarkets(fresh, old) {
  if (!old || old.season !== fresh.season) return fresh;
  const now = Date.now();
  const seen = new Set(fresh.markets.map((m) => m.id));
  const kept = old.markets.filter((m) => !seen.has(m.id) && now - Date.parse(m.seenAt || 0) < FUTURES_KEEP_MS);
  return { ...fresh, markets: [...fresh.markets, ...kept].sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'team' ? -1 : 1) || (MARKET_ORDER[a.type] ?? 3) - (MARKET_ORDER[b.type] ?? 3)) };
}

async function futures(teams, teamOut, prev) {
  if (prev.futures?.fetchedAt && Date.now() - Date.parse(prev.futures.fetchedAt) < FUTURES_TTL_MS) return prev.futures;
  const byLeague = new Map();
  for (const t of teams) {
    const k = `${t.sport}/${t.espnLeague}`;
    byLeague.set(k, [...(byLeague.get(k) || []), t]);
  }
  const out = { fetchedAt: new Date().toISOString(), leagues: {} };
  for (const [k, nyTeams] of byLeague) {
    const [sport, league] = k.split('/');
    const old = prev.futures?.leagues?.[nyTeams[0].league];
    const res = await attempt(`${league} futures`, () => leagueFutures(sport, league, nyTeams, teamOut));
    out.leagues[nyTeams[0].league] = res ? mergeMarkets(res, old) : old || null;
  }
  return out;
}

// ───────────────────────── fantasy football ─────────────────────────
// Sleeper's public API: league week, weekly projections (rotowire) and stats, and trending
// waiver adds/drops across all Sleeper leagues.

const SLEEPER = 'https://api.sleeper.app';
const FANTASY_POS = ['QB', 'RB', 'WR', 'TE', 'K', 'DEF'];

async function fantasy(teams, prev) {
  const nfl = new Map(teams.filter((t) => t.league === 'NFL').map((t) => [t.espn.toUpperCase(), t.key]));
  const state = await fetchJSON(`${SLEEPER}/v1/state/nfl`);
  const week = Number(state.display_week || state.week);
  const season = state.season;
  if (state.season_type !== 'regular' && state.season_type !== 'post') return { season, week, offseason: true, fetchedAt: new Date().toISOString() };
  const q = `season_type=${state.season_type}&${FANTASY_POS.map((p) => `position[]=${p}`).join('&')}`;
  const [proj, stats, last] = await Promise.all([
    fetchJSON(`${SLEEPER}/projections/nfl/${season}/${week}?${q}`),
    attempt('fantasy stats', () => fetchJSON(`${SLEEPER}/stats/nfl/${season}/${week}?${q}`), []),
    week > 1 ? attempt('fantasy last week', () => fetchJSON(`${SLEEPER}/stats/nfl/${season}/${week - 1}?${q}`), []) : [],
  ]);
  const pts = (s) => (s?.stats?.pts_ppr == null ? null : { ppr: s.stats.pts_ppr, half: s.stats.pts_half_ppr, std: s.stats.pts_std });
  const statMap = new Map((stats || []).map((s) => [s.player_id, s]));
  const lastMap = new Map((last || []).map((s) => [s.player_id, s]));
  const who = new Map();
  for (const p of [...proj, ...(stats || []), ...(last || [])]) if (p.player && !who.has(p.player_id)) who.set(p.player_id, p);
  const name = (p) => (p.player.position === 'DEF' ? `${p.player.first_name} ${p.player.last_name} D/ST` : `${p.player.first_name} ${p.player.last_name}`);

  const players = proj.filter((p) => nfl.has(p.team) && FANTASY_POS.includes(p.player?.position) && (p.stats?.pts_ppr ?? 0) >= 1)
    .map((p) => ({
      id: p.player_id, teamKey: nfl.get(p.team), name: name(p), pos: p.player.position, opp: p.opponent || '',
      injury: p.player.injury_status || '', proj: pts(p), actual: pts(statMap.get(p.player_id)), last: pts(lastMap.get(p.player_id)),
    }))
    .sort((a, b) => b.proj.ppr - a.proj.ppr);

  const trend = async (kind) => (await attempt(`fantasy trending ${kind}`, () => fetchJSON(`${SLEEPER}/v1/players/nfl/trending/${kind}?lookback_hours=24&limit=25`), []))
    .map((t) => { const p = who.get(t.player_id); return p ? { name: name(p), pos: p.player.position, team: p.team || p.player.team || '', teamKey: nfl.get(p.team || p.player.team) || null, count: t.count } : null; })
    .filter(Boolean).slice(0, 12);
  // A team with no projections this week is on its bye.
  const byes = [...nfl.values()].filter((k) => !players.some((p) => p.teamKey === k));
  return { season, week, players, byes, trending: { add: await trend('add'), drop: await trend('drop') }, fetchedAt: new Date().toISOString() };
}

// Last few finished games with their closing lines. Schedules carry scores but no lines, so a line
// comes from (1) last run's results, (2) the pregame line we saved while it was the next game, or
// (3) the game summary's pickcenter, fetched a few games per run and never again once checked.
async function recentResults(team, base, t, done, prevTeam) {
  const known = new Map();
  for (const r of prevTeam.results || []) if (r.odds || r.lineChecked) known.set(String(r.id), r.odds || null);
  for (const g of [prevTeam.nextGame, prevTeam.lastGame]) if (g?.id && g.odds && !known.get(String(g.id))) known.set(String(g.id), g.odds);
  let budget = LINE_BACKFILL_PER_RUN;
  const out = [];
  for (const g of done.slice(-RESULTS_KEPT).reverse()) {
    let odds = known.get(String(g.id)) ?? null;
    let lineChecked = known.has(String(g.id));
    if (!lineChecked && budget > 0) {
      budget--;
      const sum = await attempt(`${team.key} line ${g.id}`, () => fetchJSON(`${base}/summary?event=${g.id}`));
      if (sum) {
        odds = parseOdds(sum.pickcenter || sum.odds, { home: g.home, abbr: t.abbreviation, oppAbbr: g.opponentAbbr, sport: team.sport });
        lineChecked = true;
      }
    }
    out.push({ id: g.id, date: g.date, home: g.home, opponent: g.opponent, opponentAbbr: g.opponentAbbr,
      us: g.us, them: g.them, winner: g.winner, odds, lineChecked });
  }
  return out;
}

async function teamData(team, prevTeam = {}) {
  const base = `${ESPN}/${team.sport}/${team.espnLeague}`;
  const info = await fetchJSON(`${base}/teams/${team.espn}`);
  const t = info.team;
  const out = {
    espnId: t.id,
    abbr: t.abbreviation || "",
    logo: t.logos?.[0]?.href || '',
    record: t.record?.items?.find((i) => i.type === 'total')?.summary || t.record?.items?.[0]?.summary || '',
    standing: t.standingSummary || '',
    nextGame: t.nextEvent?.[0] ? gameSummary(t.nextEvent[0], t.id, team.sport) : null,
    lastGame: null,
    roster: [],
  };

  let sched = await attempt(`${team.key} schedule`, () => fetchJSON(`${base}/teams/${t.id}/schedule`));
  // Once the postseason starts ESPN defaults to postseason games, which is empty for teams that missed it.
  if (!sched?.events?.some((e) => e.competitions?.[0]?.status?.type?.state === 'post')) {
    const regular = await attempt(`${team.key} regular season`, () => fetchJSON(`${base}/teams/${t.id}/schedule?seasontype=2`));
    if (regular?.events?.length) sched = { ...regular, events: [...regular.events, ...(sched?.events || [])] };
  }
  if (sched?.events) {
    const games = sched.events.map((e) => gameSummary(e, t.id, team.sport)).filter(Boolean);
    const done = games.filter((g) => g.state === 'post');
    out.lastGame = done[done.length - 1] || null;
    if (team.sport === 'football') out.playedIds = done.map((g) => String(g.id));
    if (!out.nextGame || out.nextGame.state === 'post') out.nextGame = games.find((g) => g.state !== 'post') || null;
    out.results = await recentResults(team, base, t, done, prevTeam);
    out.seasonYear = sched.requestedSeason?.year || sched.season?.year || null;
  }

  // Team schedules carry no betting lines; the scoreboard for the game's date does.
  if (out.nextGame && !out.nextGame.odds) {
    const day = new Date(out.nextGame.date).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }).replace(/-/g, '');
    const board = await attempt(`${team.key} odds`, () => fetchJSON(`${base}/scoreboard?dates=${day}`));
    const ev = board?.events?.find((e) => String(e.id) === String(out.nextGame.id));
    if (ev) out.nextGame = { ...out.nextGame, odds: gameSummary(ev, t.id, team.sport)?.odds || null };
  }

  const roster = await attempt(`${team.key} roster`, () => fetchJSON(`${base}/teams/${t.id}/roster`));
  const espnList = roster ? espnRoster(roster) : [];
  const official = await officialRoster(team, espnList);
  out.roster = official || espnList;
  // Roster diffs only compare like with like; a source change (or this format change) skips one diff.
  out.rosterSource = official ? (team.mlbId ? 'mlb' : 'nhl') : 'espn-v2';
  // ESPN athlete ids → names, for matching player award futures to this team's players.
  out.espnPlayers = Object.fromEntries(espnList.map((p) => [p.id, p.name]));

  const news = await attempt(`${team.key} espn news`, () => fetchJSON(`${base}/news?team=${t.id}&limit=30`), { articles: [] });
  out.news = espnNews(news);

  return out;
}

// ───────────────────────── MLB transactions ─────────────────────────

async function mlbTransactions(team) {
  const end = new Date();
  const start = new Date(end - 45 * 864e5);
  const d = (x) => x.toISOString().slice(0, 10);
  const json = await fetchJSON(`https://statsapi.mlb.com/api/v1/transactions?teamId=${team.mlbId}&startDate=${d(start)}&endDate=${d(end)}`);
  return (json.transactions || []).filter((t) => t.description).map((t) => ({
    id: `mlb-${t.id}`,
    team: team.key,
    date: isoOrNull(t.effectiveDate || t.date) || isoOrNull(t.date),
    type: t.typeDesc || 'Transaction',
    player: t.person?.fullName || '',
    description: t.description,
    source: 'MLB.com',
    url: `https://www.mlb.com/${team.name.toLowerCase()}/roster/transactions`,
  }));
}

// ───────────────────────── beat reporters ─────────────────────────

async function xPosts(reporters, teams, prev, token) {
  const auth = { headers: { authorization: `Bearer ${token}` } };
  const sinceIds = { ...(prev.insiderState?.sinceIds || {}) };
  const posts = [];
  const startTime = new Date(Date.now() - 24 * 3600e3).toISOString();
  for (const query of buildXQueries(reporters)) {
    const key = createHash('sha1').update(query).digest('hex').slice(0, 12);
    let json = await attempt('x search', () => fetchJSON(xSearchUrl(query, { sinceId: sinceIds[key], startTime }), auth));
    // since_id older than X's 7-day search window is rejected; fall back to a time window.
    if (!json && sinceIds[key]) json = await attempt('x search retry', () => fetchJSON(xSearchUrl(query, { startTime }), auth));
    if (!json) continue;
    if (json.meta?.newest_id) sinceIds[key] = json.meta.newest_id;
    posts.push(...parseXSearch(json, reporters, teams));
  }

  // Once a day, look up every handle so renamed or deleted accounts get flagged.
  let missing = prev.reporterStatus?.missing || [];
  let checkedAt = prev.reporterStatus?.checkedAt || null;
  if (!checkedAt || Date.now() - Date.parse(checkedAt) > REPORTER_CHECK_HOURS * 3600e3) {
    const handles = reporters.filter((r) => r.x).map((r) => r.x);
    const found = new Set();
    let ok = true;
    for (let i = 0; i < handles.length; i += 100) {
      const json = await attempt('x user lookup', () => fetchJSON(`https://api.x.com/2/users/by?usernames=${handles.slice(i, i + 100).join(',')}`, auth));
      if (!json) { ok = false; break; }
      for (const u of json.data || []) found.add(u.username.toLowerCase());
    }
    if (ok) { missing = handles.filter((h) => !found.has(h.toLowerCase())); checkedAt = new Date().toISOString(); }
  }
  return { posts, sinceIds, missing, checkedAt };
}

// Articles from each team's own feeds (NY Post team pages, team sites) count as insider posts under the writer's
// byline, so every team has some even without X. Staff and wire bylines are left out.
const STAFF_BYLINE = /\b(staff|post|news|associated|press|ap|reuters|desk|editors?|wire|admin|sports|com)\b|[@\d]/i;
export function bylinePosts(items, teamKey) {
  return items.flatMap((i) => {
    const writer = (i.author || '').split(/\s*(?:,|&|\band\b)\s*/i)[0].trim();
    if (!i.published || !/^\S+\s+\S/.test(writer) || writer.length > 40 || STAFF_BYLINE.test(writer)) return [];
    return [{
      id: `rss-${normTitle(i.title).replace(/ /g, '-').slice(0, 60)}`, platform: 'article', url: i.url, published: i.published,
      text: i.title, image: i.image, reporter: writer, outlet: cleanSource(i.source).replace(/\s*-\s*(all posts|front page)$/i, ''), handle: '', avatar: '',
      teams: [teamKey], ...classify(i.title), national: false,
    }];
  });
}

async function insiders(teams, prev, teamArticles = []) {
  const dir = JSON.parse(await readFile(path.join(DATA_DIR, 'reporters.json'), 'utf8'));
  const reporters = flattenReporters(dir);
  const token = process.env.X_BEARER_TOKEN;

  const x = token ? await xPosts(reporters, teams, prev, token) : null;
  if (!token) errors.push('X_BEARER_TOKEN not set: X posts skipped');

  const bsky = (await Promise.all(reporters.filter((r) => r.bsky).map((r) =>
    attempt(`bsky ${r.bsky}`, async () => parseBskyFeed(await fetchJSON(bskyFeedUrl(r.bsky)), r, teams), [])))).flat();

  const rss = (await Promise.all(reporters.filter((r) => r.rss).map((r) =>
    attempt(`rss ${r.name}`, async () => parseFeed(await fetchText(r.rss), r.outlet).map((i) => ({
      id: `rss-${normTitle(i.title).replace(/ /g, '-').slice(0, 60)}`, platform: 'article', url: i.url, published: i.published,
      text: i.title, image: i.image, reporter: r.name, outlet: r.outlet, handle: r.x || '', avatar: '',
      teams: teamsForPost(i.title, r, teams), ...classify(i.title), national: !r.team,
    })).filter((p) => p.published && p.teams.length), [])))).flat();

  const cutoff = Date.now() - INSIDER_MAX_AGE_DAYS * 864e5;
  const posts = mergePosts(x?.posts || [], bsky, rss, teamArticles, prev.insiders || [])
    .filter((p) => Date.parse(p.published) >= cutoff)
    .slice(0, MAX_INSIDERS);

  // Last post per reporter, carried across runs, to spot handles that went quiet.
  const lastPost = { ...(prev.reporterStatus?.lastPost || {}) };
  for (const p of posts) if (!lastPost[p.reporter] || p.published > lastPost[p.reporter]) lastPost[p.reporter] = p.published;
  const staleCutoff = Date.now() - STALE_REPORTER_DAYS * 864e5;
  const stale = token ? reporters.filter((r) => lastPost[r.name] && Date.parse(lastPost[r.name]) < staleCutoff).map((r) => r.name) : [];

  return {
    insiders: posts,
    insiderState: { sinceIds: x?.sinceIds || prev.insiderState?.sinceIds || {} },
    reporterStatus: {
      checkedAt: x?.checkedAt || prev.reporterStatus?.checkedAt || null,
      missing: x?.missing || prev.reporterStatus?.missing || [],
      stale,
      lastPost,
    },
  };
}

// ───────────────────────── main ─────────────────────────

// Nicknames like "Giants" or "Rangers" are ambiguous league-wide, so cross-tagging only
// uses the unambiguous keywords in teams.json; the source team is always kept.
function tagTeams(item, teams) {
  const text = `${item.title} ${item.summary}`;
  const keys = new Set(item.teams || []);
  for (const t of teams) if (t.keywords.some((k) => new RegExp(`\\b${k}\\b`, 'i').test(text))) keys.add(t.key);
  return [...keys];
}

// ───────────────────────── podcasts ─────────────────────────
// Latest episodes from New York team podcasts, found through the Apple Podcasts directory (sports/data/podcasts.json).
// Shows put out an episode or two a day at most, so this refreshes every few hours, not every run.
const PODCAST_REFRESH_HOURS = 4;
const PODCAST_MAX_AGE_DAYS = 21;
const SHOWS_PER_TEAM = 3;
const EPISODES_PER_SHOW = 2;

const durationSecs = (d = '') => {
  const parts = String(d).trim().split(':').map(Number);
  if (parts.some(Number.isNaN)) return 0;
  return parts.reduce((s, n) => s * 60 + n, 0);
};

// A show can ask directories not to list it (<itunes:block>Yes</itunes:block> or <podcast:block>yes</podcast:block>
// in its feed's channel section). Those shows are skipped. A block aimed at one platform (<podcast:block id="spotify">) isn't about us.
export function feedBlocked(xml) {
  const channel = xml.split(/<item[\s>]/i)[0];
  return /<itunes:block>\s*yes\s*<\/itunes:block>/i.test(channel) || /<podcast:block>\s*yes\s*<\/podcast:block>/i.test(channel);
}

export function parseEpisodes(xml) {
  if (feedBlocked(xml)) return [];
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || [];
  return blocks.map((b) => ({
    title: stripTags(tag(b, 'title')),
    published: isoOrNull(tag(b, 'pubDate')),
    audio: attr(b, 'enclosure', 'url'),
    link: stripTags(tag(b, 'link')),
    seconds: durationSecs(stripTags(tag(b, 'itunes:duration'))),
    image: attr(b, 'itunes:image', 'href'),
  })).filter((e) => e.title && e.published && /^https:\/\//.test(e.audio));
}

async function podcasts(teams, prev) {
  const old = prev.podcasts;
  const configText = await readFile(path.join(DATA_DIR, 'podcasts.json'), 'utf8');
  const configKey = String(configText.length) + ':' + [...configText].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 0);
  // Refetch early when the show list changed.
  if (old?.updatedAt && old.configKey === configKey && Date.now() - Date.parse(old.updatedAt) < PODCAST_REFRESH_HOURS * 36e5) return old;
  const config = JSON.parse(configText);
  const cutoff = Date.now() - PODCAST_MAX_AGE_DAYS * 864e5;
  const episodes = [];
  const shows = [];
  for (const team of teams) {
    const conf = config[team.key];
    if (!conf) continue;
    const picked = [];
    if (conf.ids?.length) {
      const res = await attempt(`${team.key} podcast lookup`, () => fetchJSON(`https://itunes.apple.com/lookup?id=${conf.ids.join(',')}&entity=podcast`), { results: [] });
      picked.push(...(res.results || []).filter((r) => r.feedUrl));
    }
    const max = conf.max || SHOWS_PER_TEAM;
    // Shows we always want, found by exact name.
    for (const name of conf.names || []) {
      const res = await attempt(`${team.key} podcast find ${name}`, () => fetchJSON(`https://itunes.apple.com/search?media=podcast&limit=10&term=${encodeURIComponent(name)}`), { results: [] });
      const hit = (res.results || []).find((r) => r.feedUrl && (r.collectionName || '').toLowerCase().includes(name.toLowerCase()) && !picked.some((p) => p.collectionId === r.collectionId));
      if (hit) picked.push(hit); else console.log(`  podcast not found: ${name}`);
    }
    if (conf.search && picked.length < max) {
      const res = await attempt(`${team.key} podcast search`, () => fetchJSON(`https://itunes.apple.com/search?media=podcast&limit=25&term=${encodeURIComponent(conf.search)}`), { results: [] });
      const nick = team.name.toLowerCase();
      for (const r of res.results || []) {
        if (picked.length >= max) break;
        if (!r.feedUrl || picked.some((p) => p.collectionId === r.collectionId)) continue;
        if (!(r.collectionName || '').toLowerCase().includes(nick)) continue;
        // Skip shows that have gone quiet.
        if (r.releaseDate && Date.parse(r.releaseDate) < cutoff) continue;
        picked.push(r);
      }
    }
    for (const show of picked.slice(0, max)) {
      const eps = await attempt(`${team.key} podcast ${show.collectionName}`, async () => parseEpisodes(await fetchText(show.feedUrl, { timeout: 20000 })), []);
      const recent = eps.filter((e) => Date.parse(e.published) >= cutoff).sort((a, b) => b.published.localeCompare(a.published)).slice(0, EPISODES_PER_SHOW);
      if (!recent.length) continue;
      const info = { team: team.key, show: show.collectionName, by: show.artistName || '', showUrl: show.collectionViewUrl || '', art: show.artworkUrl600 || show.artworkUrl100 || '' };
      shows.push(info);
      for (const e of recent) episodes.push({ ...info, id: `${show.collectionId}-${normTitle(e.title).replace(/ /g, '-').slice(0, 40)}`, title: e.title, published: e.published, audio: e.audio, link: e.link || show.collectionViewUrl || '', seconds: e.seconds, image: e.image || info.art });
    }
  }
  // A failed run keeps the last good list rather than emptying the page.
  if (!episodes.length && old?.episodes?.length) return old;
  episodes.sort((a, b) => b.published.localeCompare(a.published));
  return { updatedAt: new Date().toISOString(), configKey, shows, episodes };
}

// ───────── YouTube videos ─────────
// Every channel has a public feed of its 15 newest uploads (no key needed). Handles from videos.json are turned
// into channel ids once, by reading the channel page, and the ids are kept in feed.json.
const VIDEO_REFRESH_HOURS = 3;
const VIDEO_MAX_AGE_DAYS = 14;
const VIDEOS_PER_TEAM = 8;
const VIDEOS_PER_CHANNEL = 2;

async function channelId(handle, known) {
  if (known[handle]) return known[handle];
  const html = await fetchText(`https://www.youtube.com/${handle}`, { timeout: 15000, headers: { 'Accept-Language': 'en-US,en;q=0.9', Cookie: 'CONSENT=YES+1' } });
  const id = html.match(/<link rel="canonical" href="https:\/\/www\.youtube\.com\/channel\/(UC[\w-]{22})"/)?.[1]
    || html.match(/"externalId":"(UC[\w-]{22})"/)?.[1];
  if (!id) throw new Error('no channel id on page');
  known[handle] = id;
  return id;
}

// Fallback when the feed is refused: the channel's Videos tab, which carries the same uploads in its page data
// with relative dates ("3 days ago").
const UNIT_MS = { second: 1e3, minute: 6e4, hour: 36e5, day: 864e5, week: 6048e5, month: 2592e6, year: 31536e6 };
const UNIT_ALIAS = { s: 'second', sec: 'second', m: 'minute', min: 'minute', h: 'hour', hr: 'hour', d: 'day', w: 'week', wk: 'week', mo: 'month', y: 'year', yr: 'year' };
const AGO = /"(?:content|simpleText)":"(?:Streamed |Premiered )?(\d+)\s?(seconds?|minutes?|hours?|days?|weeks?|months?|years?|sec|min|mo|hr|wk|yr|s|m|h|d|w|y) ago"/;
const agoToIso = (m) => new Date(Date.now() - Number(m[1]) * UNIT_MS[UNIT_ALIAS[m[2]] || m[2].replace(/s$/, '')]).toISOString();
function parseChannelPage(html) {
  const channel = decodeEntities(html.match(/<meta property="og:title" content="([^"]*)"/)?.[1] || '');
  const out = [];
  for (const chunk of html.split('"videoRenderer":{').slice(1)) {
    const c = chunk.slice(0, 4000);
    const id = c.match(/^"videoId":"([\w-]{11})"/)?.[1];
    const title = c.match(/"title":\{"runs":\[\{"text":"((?:[^"\\]|\\.)*)"/)?.[1];
    const when = c.match(AGO);
    if (!id || !title || !when) continue;
    out.push({ id, title: JSON.parse(`"${title}"`), published: agoToIso(when), short: false, views: 0, channel });
  }
  // Current layout: "lockupViewModel" blocks.
  for (const chunk of html.split('"lockupViewModel":{').slice(1)) {
    const id = chunk.match(/"contentId":"([\w-]{11})"/)?.[1];
    const title = chunk.match(/"title":\{"content":"((?:[^"\\]|\\.)*)"/)?.[1];
    const when = chunk.match(AGO);
    if (!id || !title || !when || out.some((v) => v.id === id)) continue;
    out.push({ id, title: JSON.parse(`"${title}"`), published: agoToIso(when), short: false, views: 0, channel });
  }
  return out;
}

function parseYouTubeFeed(xml) {
  const channel = decodeEntities(xml.match(/<author>\s*<name>([^<]*)<\/name>/)?.[1] || '');
  return [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(([, e]) => ({
    id: e.match(/<yt:videoId>([\w-]{11})<\/yt:videoId>/)?.[1],
    title: decodeEntities(e.match(/<title>([^<]*)<\/title>/)?.[1] || ''),
    published: e.match(/<published>([^<]*)<\/published>/)?.[1] || '',
    short: /href="https:\/\/www\.youtube\.com\/shorts\//.test(e),
    views: Number(e.match(/<media:statistics views="(\d+)"/)?.[1] || 0),
    channel,
  })).filter((v) => v.id && v.published);
}

async function videos(teams, prev) {
  const old = prev.videos;
  if (old?.updatedAt && (old.items?.length || 0) >= 20 && Date.now() - Date.parse(old.updatedAt) < VIDEO_REFRESH_HOURS * 36e5) return old;
  const config = JSON.parse(await readFile(path.join(DATA_DIR, 'videos.json'), 'utf8'));
  const known = { ...(old?.channels || {}) };
  const cutoff = Date.now() - VIDEO_MAX_AGE_DAYS * 864e5;
  const byKey = Object.fromEntries(teams.map((t) => [t.key, t]));
  const resolve = async (handles) => {
    for (const h of handles) {
      const id = await attempt(`youtube ${h}`, () => channelId(h, known));
      if (id) return { handle: h, id };
    }
    return null;
  };
  // YouTube answers bursts of feed requests with 503s, so feeds are fetched one at a time with a short gap,
  // retrying a refused one twice.
  let queue = Promise.resolve();
  let failed = 0, fetched = 0;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const getFeed = async (id) => {
    for (const wait of [0, 2000]) {
      if (wait) await sleep(wait);
      try { return await fetchText(`https://www.youtube.com/feeds/videos.xml?channel_id=${id}`); } catch (err) { if (wait === 2000 || !/50[234]|429/.test(err.message)) throw err; }
    }
  };
  const fetchUploads = (ch) => {
    const run = queue.then(async () => {
      await sleep(700);
      fetched++;
      const xml = await attempt(`youtube feed ${ch.handle}`, () => getFeed(ch.id));
      let list = xml ? parseYouTubeFeed(xml) : null;
      if (!list) {
        list = await attempt(`youtube page ${ch.handle}`, async () => {
          const html = await fetchText(`https://www.youtube.com/channel/${ch.id}/videos`, { timeout: 20000, headers: { 'Accept-Language': 'en-US,en;q=0.9', Cookie: 'CONSENT=YES+1' } });
          const got = parseChannelPage(html);
          return got;
        });
        if (!list?.length) { failed++; return []; }
      }
      return list.filter((v) => !v.short && Date.parse(v.published) >= cutoff && v.title.length > 8 && !/^new video$/i.test(v.title.trim()));
    });
    queue = run.catch(() => {});
    return run;
  };
  const words = (t) => [t.name, ...(t.keywords || [])].map((w) => new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i'));
  const pool = Object.fromEntries(teams.map((t) => [t.key, []]));

  await Promise.all(Object.entries(config.teams || {}).map(async ([key, list]) => {
    if (!pool[key]) return;
    for (const handles of list) {
      const ch = await resolve(handles);
      if (ch) for (const v of await fetchUploads(ch)) pool[key].push({ ...v, handle: ch.handle });
    }
  }));
  await Promise.all((config.shared || []).map(async (s) => {
    const ch = await resolve(s.handles);
    if (!ch) return;
    const ups = await fetchUploads(ch);
    for (const key of s.teams) {
      const t = byKey[key];
      if (!t) continue;
      const re = words(t);
      for (const v of ups) if (re.some((r) => r.test(v.title))) pool[key].push({ ...v, handle: ch.handle });
    }
  }));

  const items = [];
  for (const [key, list] of Object.entries(pool)) {
    const seen = new Set();
    const perChannel = {};
    list.sort((a, b) => b.published.localeCompare(a.published));
    for (const v of list) {
      if (items.filter((x) => x.team === key).length >= VIDEOS_PER_TEAM) break;
      if (seen.has(v.id) || (perChannel[v.handle] || 0) >= VIDEOS_PER_CHANNEL) continue;
      seen.add(v.id);
      perChannel[v.handle] = (perChannel[v.handle] || 0) + 1;
      items.push({ team: key, id: v.id, title: v.title, channel: v.channel, handle: v.handle, published: v.published });
    }
  }
  // When many feeds were refused, keep last run's videos for those teams and try again next run instead of in 3 hours.
  const patchy = failed > fetched / 3;
  if (patchy && old?.items?.length) {
    const have = new Set(items.map((v) => v.id));
    for (const v of old.items) if (!items.some((x) => x.team === v.team) && !have.has(v.id) && Date.parse(v.published) >= cutoff) items.push(v);
  }
  if (!items.length && old?.items?.length) return { ...old, channels: known };
  items.sort((a, b) => b.published.localeCompare(a.published));
  if (patchy) console.log(`videos: ${failed} of ${fetched} feeds refused; retrying next run`);
  console.log(`videos: ${items.length} from ${new Set(items.map((v) => v.handle)).size} channels; channels resolved ${Object.keys(known).length}`);
  return { updatedAt: patchy ? new Date(0).toISOString() : new Date().toISOString(), channels: known, items };
}

async function main() {
  const teams = JSON.parse(await readFile(path.join(DATA_DIR, 'teams.json'), 'utf8'));
  const prev = await attempt('previous feed', async () => JSON.parse(await readFile(FEED_PATH, 'utf8')), {});
  const now = new Date().toISOString();

  const teamOut = {};
  const rawNews = [];
  const teamArticles = [];
  let moves = [...(prev.moves || [])];

  await Promise.all(teams.map(async (team) => {
    const prevTeam = prev.teams?.[team.key] || {};
    const data = await attempt(`${team.key} espn`, () => teamData(team, prevTeam));
    if (data) {
      for (const n of data.news || []) rawNews.push({ ...n, teams: [team.key] });
      delete data.news;
      // A failed roster fetch keeps the last good roster rather than reporting everyone as released.
      if (!data.roster.length && prevTeam.roster?.length) data.roster = prevTeam.roster;
      teamOut[team.key] = { ...data, updatedAt: now };

      // Roster diff → moves. Skipped on the first run (nothing to compare against).
      if (prevTeam.roster?.length && data.roster.length && prevTeam.rosterSource === data.rosterSource) {
        // Keyed by name so a change of data source (ESPN → league API) isn't read as roster turnover.
        const before = new Map(prevTeam.roster.map((p) => [nameKey(p.name), p]));
        const after = new Map(data.roster.map((p) => [nameKey(p.name), p]));
        for (const [k, p] of after) {
          const old = before.get(k);
          if (!old) continue;
          const wasPs = old.group === 'Practice Squad';
          const isPs = p.group === 'Practice Squad';
          const wasIl = /^Injured (List|Reserve)$/.test(old.group);
          const isIl = /^Injured (List|Reserve)$/.test(p.group);
          const il = team.sport === 'baseball' ? 'IL' : 'IR';
          const type = wasPs && !isPs ? 'Promoted' : !wasPs && isPs ? 'Moved to practice squad'
            : !wasIl && isIl ? `Placed on ${il}` : wasIl && !isIl ? `Activated from ${il}` : '';
          if (type) moves.push({
            id: `roster-${team.key}-${k.replace(/ /g, '-')}-${type.replace(/ /g, '-').toLowerCase()}-${now.slice(0, 10)}`, team: team.key, date: now, type,
            player: p.name, description: `${p.name}${p.pos ? ` (${p.pos})` : ''}: ${type === 'Promoted' ? 'promoted from the practice squad to the active roster' : type.startsWith('Placed on') ? `placed on ${p.status || (il === 'IL' ? 'the injured list' : 'injured reserve')}` : type.toLowerCase()}.`, source: 'Roster tracker',
          });
        }
        for (const [k, p] of after) if (!before.has(k)) moves.push({
          id: `roster-${team.key}-${k.replace(/ /g, '-')}-in-${now.slice(0, 10)}`, team: team.key, date: now, type: 'Added to roster',
          player: p.name, description: `${p.name}${p.pos ? ` (${p.pos})` : ''} ${p.group === 'Practice Squad' ? 'signed to the practice squad' : `joined the ${team.full} roster`}.`, source: 'Roster tracker',
        });
        for (const [k, p] of before) if (!after.has(k)) moves.push({
          id: `roster-${team.key}-${k.replace(/ /g, '-')}-out-${now.slice(0, 10)}`, team: team.key, date: now, type: 'Removed from roster',
          player: p.name, description: `${p.name}${p.pos ? ` (${p.pos})` : ''} is no longer on the ${team.full} roster.`, source: 'Roster tracker',
        });
      }
    } else if (prev.teams?.[team.key]) {
      teamOut[team.key] = prevTeam;
    }

    if (team.mlbId) moves.push(...await attempt(`${team.key} mlb transactions`, () => mlbTransactions(team), []));

    const gn = `https://news.google.com/rss/search?q=${encodeURIComponent(`${team.query} when:7d`)}&hl=en-US&gl=US&ceid=US:en`;
    const gnMoves = `https://news.google.com/rss/search?q=${encodeURIComponent(`${team.query} (signs OR trade OR waived OR released OR acquire OR "injured reserve" OR "injured list" OR activated OR recalled OR claimed) when:14d`)}&hl=en-US&gl=US&ceid=US:en`;
    const gnRumors = `https://news.google.com/rss/search?q=${encodeURIComponent(`${team.query} (rumors OR rumor OR "trade talks" OR "interest in" OR "linked to" OR "trade target" OR pursuing OR suitors) when:14d`)}&hl=en-US&gl=US&ceid=US:en`;
    // Trade-rumor sites and the rumor search mark everything as rumor unless it reads as a done deal.
    const rumorSources = new Set([gnRumors, ...(team.rumorFeeds || [])]);
    for (const url of [gn, gnMoves, ...team.feeds, ...rumorSources]) {
      const items = await attempt(`${team.key} ${hostOf(url)}`, async () => parseFeed(await fetchText(url), hostOf(url)), []);
      for (const i of items.slice(0, 40)) rawNews.push({ ...i, teams: [team.key], rumorSource: rumorSources.has(url) });
      if (team.feeds.includes(url)) teamArticles.push(...bylinePosts(items, team.key));
    }
  }));

  await attempt('game injuries', () => gameInjuries(teams, teamOut, prev.teams, { fetchJSON, attempt }));

  // Merge, tag, dedupe news. Previous items are kept so stories persist between runs.
  const cutoff = Date.now() - NEWS_MAX_AGE_DAYS * 864e5;
  const byKey = new Map();
  for (const item of [...rawNews, ...(prev.news || [])]) {
    if (!item.published || Date.parse(item.published) < cutoff) continue;
    const k = normTitle(item.title);
    const existing = byKey.get(k);
    const teamKeys = tagTeams(item, teams);
    if (existing) {
      existing.teams = [...new Set([...existing.teams, ...teamKeys])];
      existing.image ||= item.image;
      existing.summary ||= item.summary;
      if (item.rumorSource && !existing.rumorSource) Object.assign(existing, { rumorSource: true }, classify(existing.title, { rumorSource: true }));
      continue;
    }
    byKey.set(k, {
      id: k.replace(/ /g, '-').slice(0, 60),
      title: item.title,
      url: item.url,
      summary: item.summary || '',
      source: cleanSource(item.source) || hostOf(item.url),
      published: item.published,
      image: item.image || '',
      teams: teamKeys,
      rumorSource: !!item.rumorSource,
      ...classify(item.title, { rumorSource: !!item.rumorSource }),
    });
  }
  // Re-classify every item (older items were stored under older rules), then drop unsupported team tags,
  // near-duplicates and future-dated placeholders.
  const rosters = Object.fromEntries(Object.entries(teamOut).map(([k, v]) => [k, v?.roster || []]));
  const sorted = [...byKey.values()]
    .map((n) => ({ ...n, ...classify(n.title, { rumorSource: !!n.rumorSource }) }))
    .sort((a, b) => Date.parse(b.published) - Date.parse(a.published));
  const news = cleanNews(sorted, teams, rosters).slice(0, MAX_NEWS);

  const insiderData = await insiders(teams, prev, teamArticles);
  const futuresData = await futures(teams, teamOut, prev);
  // Fantasy football is off the site for now; flip FANTASY_ON to bring it back next season.
  const FANTASY_ON = false;
  const fantasyData = FANTASY_ON ? (await attempt('fantasy', () => fantasy(teams, prev))) || prev.fantasy || null : null;
  const podcastData = (await attempt('podcasts', () => podcasts(teams, prev))) || prev.podcasts || null;
  const videoData = (await attempt('videos', () => videos(teams, prev))) || prev.videos || null;
  const gamesPath = path.join(DATA_DIR, 'league-games.json');
  const storedGames = await attempt('league games file', async () => JSON.parse(await readFile(gamesPath, 'utf8')), null);
  const proj = await attempt('projector', () => projector(teams, teamOut, storedGames, { fetchJSON, attempt }));
  if (proj) await writeFile(gamesPath, JSON.stringify(proj.store) + '\n');
  const projectorData = proj?.data || prev.projector || null;
  const tdPath = path.join(DATA_DIR, 'td-games.json');
  const tdStored = await attempt('td games file', async () => JSON.parse(await readFile(tdPath, 'utf8')), null);
  const td = await attempt('touchdowns', () => touchdowns(teams, teamOut, tdStored, { fetchJSON, attempt }));
  if (td) { await writeFile(tdPath, JSON.stringify(td.store) + '\n'); console.log(td.log); console.log(td.detail); }
  const touchdownData = td?.data || prev.touchdowns || null;
  // College basketball lives in its own file (sports/data/college.json) so only the college pages load it.
  const collegePath = path.join(DATA_DIR, 'college.json');
  const collegeTeams = await attempt('college teams file', async () => JSON.parse(await readFile(path.join(DATA_DIR, 'college-teams.json'), 'utf8')), []);
  const collegePrev = await attempt('college file', async () => JSON.parse(await readFile(collegePath, 'utf8')), null);
  if (collegeTeams.length) {
    const col = await attempt('college', () => college(collegeTeams, collegePrev, { fetchJSON, fetchText, parseFeed, attempt }));
    if (col) { await writeFile(collegePath, JSON.stringify(col.data) + '\n'); console.log(col.log); }
  }
  if (proj) console.log(`projector: games ${JSON.stringify(proj.data.counts)}, upcoming ${proj.data.upcoming.length}, record ATS ${proj.data.record.spread.join('-')} totals ${proj.data.record.total.join('-')} ML ${proj.data.record.ml.join('-')} units ${JSON.stringify(proj.data.record.units)}`);

  const seen = new Set();
  moves = moves
    .filter((m) => m.date && !seen.has(m.id) && seen.add(m.id))
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
    .slice(0, MAX_MOVES);

  const content = { teams: teamOut, news, moves, ...insiderData, futures: futuresData, fantasy: fantasyData, podcasts: podcastData, videos: videoData, projector: projectorData, touchdowns: touchdownData };
  await writeFile(FEED_PATH, JSON.stringify({ generatedAt: now, ...content, errors }, null, 1) + '\n');
  console.log(`news=${news.length} moves=${moves.length} insiders=${insiderData.insiders.length} teams=${Object.keys(teamOut).length} errors=${errors.length}`);
  if (insiderData.reporterStatus.missing.length) console.warn(`  ! X handles not found: ${insiderData.reporterStatus.missing.join(', ')}`);
  if (insiderData.reporterStatus.stale.length) console.warn(`  ! No posts in ${STALE_REPORTER_DAYS}d: ${insiderData.reporterStatus.stale.join(', ')}`);
  for (const e of errors) console.warn('  ! ' + e);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => { console.error(err); process.exit(1); });
}
