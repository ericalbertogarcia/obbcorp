// Game injury reports: both teams' injuries for each New York team's next game, from ESPN's league injury lists.
// NFL reports also carry each player's latest practice status from nflverse (CC BY 4.0).
// Starts a week before NFL games and three days before the others, and logs every status change up to the game.
import { ESPN, espnRoster } from '../sports/js/espn.mjs';

const DAY = 864e5;
const LEAD_DAYS = { football: 7 };
const DEFAULT_LEAD = 3;

// Bumped when the way lists are built changes, so that change isn't logged as player news.
const VERSION = 2;
const nameKey = (n) => n.toLowerCase().replace(/\b(jr|sr|ii|iii|iv)\b\.?/g, '').replace(/[^a-z]/g, '');

const RANK = [/^out/i, /suspen/i, /doubtful/i, /questionable/i, /day-to-day/i, /probable/i, /^$/];
const rank = (s) => { const i = RANK.findIndex((r) => r.test(s)); return i < 0 ? RANK.length : i; };

// ESPN's league list has the injury and return date but skips some long-term absences; the roster has those.
export function parseInjuries(list, roster = []) {
  const byName = new Map();
  for (const i of list || []) {
    const name = i.athlete?.displayName;
    const status = typeof i.status === 'string' ? i.status : i.type?.description || '';
    if (!name || !status) continue;
    const row = { name, pos: i.athlete.position?.abbreviation || '', status, injury: i.details?.type || '', returns: i.details?.returnDate || '', date: i.date || '' };
    const old = byName.get(nameKey(name));
    if (!old || row.date > old.date) byName.set(nameKey(name), row);
  }
  for (const p of roster) if (p.status && !byName.has(nameKey(p.name))) byName.set(nameKey(p.name), { name: p.name, pos: p.pos, status: p.status, injury: '', returns: '', date: '' });
  // A newer "Active" entry clears an older designation, so it's dropped only after picking the newest.
  return [...byName.values()].filter((p) => !/^active$/i.test(p.status)).sort((a, b) => rank(a.status) - rank(b.status) || a.name.localeCompare(b.name));
}

// ── NFL practice status (nflverse) ──
const NFLVERSE = 'https://github.com/nflverse/nflverse-data/releases/download/injuries';
const NFLVERSE_ABBR = { WSH: 'WAS', LAR: 'LA' };
const PRACTICE = [[/^did not/i, 'DNP'], [/^limited/i, 'Limited'], [/^full/i, 'Full']];
// nflverse numbers playoff weeks on from the regular season; ESPN restarts at 1 and counts the Pro Bowl week.
const nflWeek = (g) => (!g.week ? null : g.seasonType === 2 ? g.week : g.seasonType === 3 ? 18 + Math.min(g.week, 4) : null);

export function parseCSV(text) {
  const rows = [[]];
  let cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += c; i++; } else quoted = false; }
    else if (c === '"') quoted = true;
    else if (c === ',') { rows.at(-1).push(cell); cell = ''; }
    else if (c === '\n') { rows.at(-1).push(cell); cell = ''; rows.push([]); }
    else if (c !== '\r') cell += c;
  }
  if (cell || rows.at(-1).length) rows.at(-1).push(cell);
  const [head, ...body] = rows;
  return body.filter((r) => r.length === head.length).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}

async function fetchPractice(season) {
  const res = await fetch(`${NFLVERSE}/injuries_${season}.csv`, { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const modified = Date.parse(res.headers.get('last-modified') || '');
  return { rows: parseCSV(await res.text()), asOf: Number.isNaN(modified) ? '' : new Date(modified).toISOString() };
}

const practiceFor = (data, abbr, week) => data.rows
  .filter((r) => r.team === (NFLVERSE_ABBR[abbr] || abbr) && Number(r.week) === week)
  .map((r) => ({ name: r.full_name, pos: r.position, practice: PRACTICE.find(([re]) => re.test(r.practice_status))?.[1] || '',
    injury: (r.report_primary_injury || r.practice_primary_injury).replace(/^Not injury related - (.)/i, (_, c) => c.toUpperCase()), status: r.report_status }));

// Adds practice status to a list, plus anyone who missed or was limited in practice, or has a game status, and isn't on it yet.
export function withPractice(list, practice) {
  const by = new Map(practice.map((p) => [nameKey(p.name), p]));
  const out = list.map((p) => { const m = by.get(nameKey(p.name)); by.delete(nameKey(p.name)); return m ? { ...p, practice: m.practice, injury: p.injury || m.injury } : p; });
  for (const p of by.values()) if (p.status || (p.practice && p.practice !== 'Full')) out.push({ ...p, returns: '', date: '' });
  return out.sort((a, b) => rank(a.status) - rank(b.status) || a.name.localeCompare(b.name));
}

// Status changes between two versions of one team's list.
export function statusChanges(before, after, team, at) {
  const was = new Map(before.map((p) => [p.name, p.status]));
  const is = new Map(after.map((p) => [p.name, p.status]));
  const out = [];
  for (const [name, to] of is) if ((was.get(name) || '') !== to) out.push({ name, team, from: was.get(name) || '', to, at });
  for (const [name, from] of was) if (from && !is.has(name)) out.push({ name, team, from, to: '', at });
  const practiced = new Map(before.map((p) => [p.name, p.practice]));
  for (const p of after) { const from = practiced.get(p.name); if (from && p.practice && from !== p.practice) out.push({ name: p.name, team, practice: true, from, to: p.practice, at }); }
  return out;
}

const facts = (g) => JSON.stringify([g.us, g.them].map((l) => l.map((p) => [p.name, p.status, p.injury, p.returns, p.practice || ''])));

// Adds `gameInjuries` to each team in teamOut that has a game coming up.
export async function gameInjuries(teams, teamOut, prevTeams, { fetchJSON, attempt, practiceData = fetchPractice }, now = Date.now()) {
  const due = teams.filter((t) => {
    const g = teamOut[t.key]?.nextGame;
    return g && g.state !== 'post' && Date.parse(g.date) - now <= (LEAD_DAYS[t.sport] || DEFAULT_LEAD) * DAY && Date.parse(g.date) > now - DAY;
  });
  const lists = {};
  await Promise.all([...new Set(due.map((t) => `${t.sport}/${t.espnLeague}`))].map(async (lg) => {
    lists[lg] = await attempt(`${lg} injuries`, () => fetchJSON(`${ESPN}/${lg}/injuries`));
  }));
  const nfl = due.find((t) => t.espnLeague === 'nfl');
  const season = nfl && (teamOut[nfl.key].nextGame.seasonYear || teamOut[nfl.key].seasonYear);
  const practice = season ? await attempt('nflverse practice', () => practiceData(season)) : null;
  const rosters = new Map();
  const rosterFor = (t, id) => {
    const url = `${ESPN}/${t.sport}/${t.espnLeague}/teams/${id}/roster`;
    if (!rosters.has(url)) rosters.set(url, attempt(`injury roster ${t.espnLeague} ${id}`, () => fetchJSON(url)).then((j) => (j ? espnRoster(j) : [])));
    return rosters.get(url);
  };
  for (const t of teams) {
    if (!teamOut[t.key]) continue;
    const { gameInjuries: _stale, ...rest } = teamOut[t.key];
    teamOut[t.key] = rest;
    if (!due.includes(t)) continue;
    const g = rest.nextGame;
    const old = prevTeams?.[t.key]?.gameInjuries;
    const same = old && old.v === VERSION && String(old.gameId) === String(g.id) ? old : null;
    const all = lists[`${t.sport}/${t.espnLeague}`]?.injuries;
    // A failed or empty fetch keeps the last good report rather than showing everyone as healthy.
    if (!all?.length) { if (same) teamOut[t.key].gameInjuries = same; continue; }
    const entry = (name) => all.find((x) => x.displayName === name);
    const [ours, theirs] = [entry(t.full), entry(g.opponent)];
    const [ourRoster, theirRoster] = await Promise.all([ours, theirs].map((x) => (x ? rosterFor(t, x.id) : [])));
    // Without a roster, long-term absences would look like players coming off the report, so wait for the next run.
    if (same && ((ours && !ourRoster.length) || (theirs && !theirRoster.length))) { teamOut[t.key].gameInjuries = same; continue; }
    const next = { v: VERSION, gameId: g.id, us: parseInjuries(ours?.injuries, ourRoster), them: parseInjuries(theirs?.injuries, theirRoster) };
    if (t.espnLeague === 'nfl') {
      const week = nflWeek(g);
      // If nflverse can't be reached, keep the practice rows from the last run.
      const pr = practice && week ? { us: practiceFor(practice, rest.abbr || t.espn.toUpperCase(), week), them: practiceFor(practice, g.opponentAbbr, week), asOf: practice.asOf } : same?.practice;
      if (pr) Object.assign(next, { practice: pr, us: withPractice(next.us, pr.us), them: withPractice(next.them, pr.them) });
    }
    const at = new Date(now).toISOString();
    const changed = !same || facts(same) !== facts(next);
    teamOut[t.key].gameInjuries = { ...next, changedAt: changed ? at : same.changedAt,
      changes: same ? [...statusChanges(same.us, next.us, t.name, at), ...statusChanges(same.them, next.them, g.opponent, at), ...(same.changes || [])].slice(0, 20) : [] };
  }
  return due.length;
}
