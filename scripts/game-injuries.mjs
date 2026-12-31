// Game injury reports: both teams' injuries for each New York team's next game, from ESPN's league injury lists.
// Starts a week before NFL games and three days before the others, and logs every status change up to the game.
import { ESPN, espnRoster } from '../sports/js/espn.mjs';

const DAY = 864e5;
const LEAD_DAYS = { football: 7 };
const DEFAULT_LEAD = 3;

// Bumped when the way lists are built changes, so that change isn't logged as player news.
const VERSION = 2;
const nameKey = (n) => n.toLowerCase().replace(/\b(jr|sr|ii|iii|iv)\b\.?/g, '').replace(/[^a-z]/g, '');

const RANK = [/^out/i, /suspen/i, /doubtful/i, /questionable/i, /day-to-day/i, /probable/i];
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

// Status changes between two versions of one team's list.
export function statusChanges(before, after, team, at) {
  const was = new Map(before.map((p) => [p.name, p.status]));
  const is = new Map(after.map((p) => [p.name, p.status]));
  const out = [];
  for (const [name, to] of is) if (was.get(name) !== to) out.push({ name, team, from: was.get(name) || '', to, at });
  for (const [name, from] of was) if (!is.has(name)) out.push({ name, team, from, to: '', at });
  return out;
}

const facts = (g) => JSON.stringify([g.us, g.them].map((l) => l.map((p) => [p.name, p.status, p.injury, p.returns])));

// Adds `gameInjuries` to each team in teamOut that has a game coming up.
export async function gameInjuries(teams, teamOut, prevTeams, { fetchJSON, attempt }, now = Date.now()) {
  const due = teams.filter((t) => {
    const g = teamOut[t.key]?.nextGame;
    return g && g.state !== 'post' && Date.parse(g.date) - now <= (LEAD_DAYS[t.sport] || DEFAULT_LEAD) * DAY && Date.parse(g.date) > now - DAY;
  });
  const lists = {};
  await Promise.all([...new Set(due.map((t) => `${t.sport}/${t.espnLeague}`))].map(async (lg) => {
    lists[lg] = await attempt(`${lg} injuries`, () => fetchJSON(`${ESPN}/${lg}/injuries`));
  }));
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
    const at = new Date(now).toISOString();
    const changed = !same || facts(same) !== facts(next);
    teamOut[t.key].gameInjuries = { ...next, changedAt: changed ? at : same.changedAt,
      changes: same ? [...statusChanges(same.us, next.us, t.name, at), ...statusChanges(same.them, next.them, g.opponent, at), ...(same.changes || [])].slice(0, 20) : [] };
  }
  return due.length;
}
