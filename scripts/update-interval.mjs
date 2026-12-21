// Decides how often the site should update right now, from the last published feed.
//   Every 10 minutes from 30 minutes before a New York game until 4 hours after it starts (or while it is live).
//   Every 30 minutes on other parts of a day when a New York team plays.
//   Every hour on days with no New York games, and every 2 hours overnight (1 to 7 AM Eastern).
// Prints GitHub Actions outputs: interval (minutes), due (true when the last update is at least that old) and why.
import { readFileSync, appendFileSync } from 'node:fs';

const feedPath = process.argv[2] || 'sports/data/feed.json';
const now = Date.now();
let feed = {};
try { feed = JSON.parse(readFileSync(feedPath, 'utf8')); } catch { /* no feed yet: update now */ }

const etDay = (t) => new Date(t).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
const etHour = Number(new Date(now).toLocaleString('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' }));
const games = Object.values(feed.teams || {}).flatMap((t) => [t.nextGame, t.lastGame]).filter((g) => g && g.date);

const MIN = 60_000;
const live = games.some((g) => g.state === 'in');
const nearGame = games.some((g) => { const start = Date.parse(g.date); return now >= start - 30 * MIN && now <= start + 240 * MIN && g.state !== 'post'; });
const gameDay = games.some((g) => etDay(g.date) === etDay(now));

let interval, why;
if (live || nearGame) { interval = 10; why = 'a New York game is on or about to start'; }
else if (gameDay) { interval = 30; why = 'a New York team plays today'; }
else if (etHour >= 1 && etHour < 7) { interval = 120; why = 'overnight, no games'; }
else { interval = 60; why = 'no New York games today'; }

const last = Date.parse(feed.generatedAt || 0) || 0;
// Two minutes of slack, because scheduled runs start a little early or late.
const due = now - last >= (interval - 2) * MIN;

const out = `interval=${interval}\ndue=${due}\nwhy=${why}\n`;
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, out);
console.log(out.trim().replace(/\n/g, ' | '), `| last update ${last ? Math.round((now - last) / MIN) + ' min ago' : 'never'}`);
