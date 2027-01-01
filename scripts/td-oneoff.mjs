// One-off: run the site's unchanged touchdowns() model for Ravens at Bengals (Dec 31, 2026). Not used by the site.
import { touchdowns } from './touchdowns.mjs';
import { teamData } from './update-sports-export.mjs';
const fetchJSON = async (url) => { const r = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; NYSportsBar/1.0)' } }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); };
const errors = [];
const attempt = async (label, fn, fb = null) => { try { return await fn(); } catch (e) { errors.push(`${label}: ${e.message}`); return fb; } };
const teams = [
  { key: 'bal', league: 'NFL', sport: 'football', espnLeague: 'nfl', espn: 'bal' },
  { key: 'cin', league: 'NFL', sport: 'football', espnLeague: 'nfl', espn: 'cin' },
];
const teamOut = {};
for (const t of teams) teamOut[t.key] = await teamData(t, {});
for (const t of teams) { const o = teamOut[t.key]; console.log(t.key, o.abbr, 'played', o.playedIds?.length, 'roster', o.roster?.length, 'next', JSON.stringify(o.nextGame)); }
const td = await touchdowns(teams, teamOut, null, { fetchJSON, attempt });
console.log(td.log);
console.log('RESULT_JSON_START');
console.log(JSON.stringify(td.data.teams));
console.log('RESULT_JSON_END');
console.log('errors', JSON.stringify(errors.slice(0, 20)));
