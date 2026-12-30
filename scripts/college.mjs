// College basketball: every Division I men's team in New York, New Jersey and Connecticut (37 programs,
// listed in sports/data/college-teams.json). Writes sports/data/college.json, which only the college pages load.
//
// Per team, from ESPN's public API: record, AP rank, conference standing, logo and colors (teams/{id}), and the
// full season schedule with results, TV and any betting line (teams/{id}/schedule?season=YYYY). Plus the AP Top 25.
// News: Google News search feeds for the bigger programs (tiers 1 and 2), refreshed every few hours, not every run.
import { gameSummary } from '../sports/js/espn.mjs';

const BASE = 'https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball';
const NEWS_REFRESH_HOURS = 3;
const NEWS_PER_TEAM = 8;

// The season is named for the year it ends: 2026-27 is 2027.
export const seasonYear = (d = new Date()) => d.getUTCFullYear() + (d.getUTCMonth() >= 6 ? 1 : 0);

async function inChunks(items, size, fn) {
  const out = [];
  for (let i = 0; i < items.length; i += size) out.push(...(await Promise.all(items.slice(i, i + size).map(fn))));
  return out;
}

const slim = (g) => g && {
  id: g.id, date: g.date, home: g.home, opponent: g.opponent, opponentAbbr: g.opponentAbbr, opponentLogo: g.opponentLogo,
  us: g.us, them: g.them, winner: g.winner, state: g.state, detail: g.detail, venue: g.venue, broadcast: g.broadcast,
  odds: g.odds || null, neutral: g.neutral || false, oppId: g.oppId || null, oppRank: g.oppRank ?? null,
};

function scheduleGames(sched, team) {
  return (sched?.events || []).map((e) => {
    const g = gameSummary(e, team.espnId, 'basketball');
    if (!g) return null;
    const comp = e.competitions?.[0];
    const opp = comp?.competitors?.find((c) => String(c.id ?? c.team?.id) !== String(team.espnId));
    const rank = opp?.curatedRank?.current;
    return slim({ ...g, neutral: !!comp?.neutralSite, oppId: opp?.team?.id ? Number(opp.team.id) : null, oppRank: rank && rank <= 25 ? rank : null });
  }).filter(Boolean).sort((a, b) => a.date.localeCompare(b.date));
}

// ESPN names these record types inconsistently ("total"/"overall", "home"/"homerecord", "road"/"away"/"awayrecord").
function recordOf(t, type) {
  const items = t.record?.items || [];
  const test = { total: /^(total|overall)$/i, home: /home/i, road: /road|away/i }[type];
  const it = items.find((x) => test.test(x.type || '') || test.test(x.description || '') || test.test(x.name || '')) || (type === 'total' ? items[0] : null);
  return it?.summary || '';
}
// ESPN's team endpoint only carries the overall record for college teams, so home and away come from the schedule.
function splitRecord(games, pick) {
  const done = games.filter((g) => g.state === 'post' && g.winner != null && pick(g));
  return done.length ? `${done.filter((g) => g.winner).length}-${done.filter((g) => !g.winner).length}` : '';
}
// Headlines about the women's team come through the same searches; this section is men's basketball.
const WOMENS = /\bwomen'?s\b|\bwbb\b|\blady\b/i;

export async function college(teams, prev, { fetchJSON, fetchText, parseFeed, attempt }) {
  const season = seasonYear();
  const old = prev?.teams || {};
  const newsDue = !prev?.newsAt || Date.now() - Date.parse(prev.newsAt) > NEWS_REFRESH_HOURS * 36e5
    || !prev?.newsSorted;

  const rows = await inChunks(teams, 8, async (team) => {
    const [info, sched] = await Promise.all([
      attempt(`college ${team.short}`, () => fetchJSON(`${BASE}/teams/${team.espnId}`)),
      attempt(`college ${team.short} schedule`, () => fetchJSON(`${BASE}/teams/${team.espnId}/schedule?season=${season}`)),
    ]);
    const t = info?.team;
    const prevRow = old[team.slug] || {};
    const games = sched ? scheduleGames(sched, team) : prevRow.games || [];
    let news = prevRow.news || [];
    if (newsDue && team.tier <= 2) {
      const q = encodeURIComponent(`"${team.short}" basketball`);
      const xml = await attempt(`college ${team.short} news`, () => fetchText(`https://news.google.com/rss/search?q=${q}+when:7d&hl=en-US&gl=US&ceid=US:en`));
      if (xml) {
        const items = parseFeed(xml, 'Google News').filter((n) => n.title && n.url && !WOMENS.test(n.title));
        items.sort((x, y) => Date.parse(y.published || 0) - Date.parse(x.published || 0));
        if (items.length) news = items.slice(0, NEWS_PER_TEAM).map((n) => ({ title: n.title, url: n.url, source: n.source || '', published: n.published || '' }));
      }
    }
    return [team.slug, {
      record: t ? recordOf(t, 'total') : prevRow.record || '',
      home: (t && recordOf(t, 'home')) || splitRecord(games, (g) => g.home && !g.neutral),
      road: (t && recordOf(t, 'road')) || splitRecord(games, (g) => !g.home && !g.neutral),
      standing: t?.standingSummary ?? prevRow.standing ?? '',
      rank: t ? (t.rank && t.rank <= 25 ? t.rank : null) : prevRow.rank ?? null,
      logo: t?.logos?.[0]?.href || prevRow.logo || '',
      color: t?.color ? `#${t.color}` : prevRow.color || '',
      alt: t?.alternateColor ? `#${t.alternateColor}` : prevRow.alt || '',
      games,
      news,
    }];
  });

  const ranks = await attempt('college rankings', () => fetchJSON(`${BASE}/rankings`));
  const all = ranks?.rankings || [];
  const poll = all.find((r) => r.type === 'ap') || all.find((r) => /\bAP\b|associated press/i.test(`${r.name || ''} ${r.shortName || ''}`)) || all[0] || null;
  const ap = poll ? {
    name: poll.name || 'AP Top 25',
    date: poll.headline || poll.date || '',
    teams: (poll.ranks || []).slice(0, 25).map((r) => ({ rank: r.current, prev: r.previous || null, id: Number(r.team?.id), name: r.team?.location || r.team?.name || '', record: r.recordSummary || '', logo: r.team?.logos?.[0]?.href || r.team?.logo || '' })),
  } : prev?.ap || null;

  // Ranks come from the AP poll itself (ESPN's team endpoint doesn't always carry one).
  const apRank = new Map((ap?.teams || []).map((r) => [r.id, r.rank]));
  for (const [slug, r] of rows) { const t = teams.find((x) => x.slug === slug); r.rank = apRank.get(Number(t.espnId)) || null; }
  const got = rows.filter(([, r]) => r.games.length).length;
  return {
    data: { newsSorted: true, at: new Date().toISOString(), newsAt: newsDue ? new Date().toISOString() : prev?.newsAt || null, season, teams: Object.fromEntries(rows), ap },
    log: `college: ${got}/${teams.length} teams with schedules, poll "${ap?.name || 'none'}" ${ap ? ap.teams.length : 0} teams (types: ${all.map((r) => r.type || r.shortName).join(',')}), ranked local: ${rows.filter(([, r]) => r.rank).map(([k, r]) => `${k} ${r.rank}`).join(', ')}, home/road sample: ${rows[0]?.[1].home}/${rows[0]?.[1].road}, news ${newsDue ? 'refreshed' : 'kept'}`,
  };
}
