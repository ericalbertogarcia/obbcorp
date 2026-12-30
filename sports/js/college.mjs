// College basketball pages: the tri-state hub (/college-basketball/) and one page per team
// (/college-basketball/<slug>/). Shared by the browser app and the prerender in scripts/build-pages.mjs.
// Data: sports/data/college-teams.json (who) + sports/data/college.json (records, schedules, AP poll, news).

const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const COLLEGE_PATH = '/college-basketball/';
export const collegePath = (t) => `${COLLEGE_PATH}${t.slug}/`;
export const STATES = { NY: 'New York', NJ: 'New Jersey', CT: 'Connecticut' };
const CONF_ORDER = ['Big East', 'ACC', 'Big Ten', 'Atlantic 10', 'MAAC', 'CAA', 'Ivy League', 'Patriot League', 'America East', 'MAC', 'NEC'];

export const COLLEGE_META = {
  title: 'NY, NJ & CT College Basketball: Scores, Schedules, Rankings & News | NY Sports Bar',
  h1: 'Tri-State College Basketball',
  description: 'Every Division I men\'s college basketball team in New York, New Jersey and Connecticut: UConn, St. John\'s, Syracuse, Rutgers, Seton Hall and 32 more. Records, rankings, schedules, scores and news.',
};

export function collegeTeamMeta(t) {
  const big = t.tier === 1;
  return {
    title: big ? `${t.short} Basketball: News, Schedule, Scores & Rankings | NY Sports Bar` : `${t.short} ${t.mascot} Basketball: Schedule, Scores & News | NY Sports Bar`,
    h1: `${t.name} Basketball`,
    description: `${t.name} men's basketball 2026-27: full schedule with TV and results, record, ${t.conference} standing${big ? ', national ranking' : ''} and the latest news.`,
  };
}

const ET = 'America/New_York';
const day = (d) => new Intl.DateTimeFormat('en-US', { timeZone: ET, weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(d));
const time = (d) => new Intl.DateTimeFormat('en-US', { timeZone: ET, hour: 'numeric', minute: '2-digit' }).format(new Date(d));
const ymdET = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: ET }).format(new Date(d));
const ago = (iso) => {
  const m = (Date.now() - Date.parse(iso)) / 6e4;
  return !iso || Number.isNaN(m) ? '' : m < 60 ? `${Math.max(1, Math.round(m))}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`;
};

const byId = (teams) => new Map(teams.map((t) => [Number(t.espnId), t]));
const where = (g) => (g.neutral ? 'vs.' : g.home ? 'vs.' : '@');
const rankTag = (r) => (r ? `<span class="col-rank">${r}</span>` : '');

function oppHTML(g, ids) {
  const local = g.oppId && ids.get(Number(g.oppId));
  const name = esc(g.opponent || '');
  return `${rankTag(g.oppRank)}${local ? `<a href="${collegePath(local)}">${name}</a>` : name}`;
}

function resultHTML(g) {
  if (g.state === 'post') {
    const w = g.winner === true ? 'W' : g.winner === false ? 'L' : '';
    return `<span class="col-res ${w === 'W' ? 'win' : w === 'L' ? 'loss' : ''}">${w}</span> ${esc(g.us)}-${esc(g.them)}`;
  }
  if (g.state === 'in') return `<span class="col-live">Live</span> ${esc(g.us)}-${esc(g.them)}`;
  return g.detail && /TBD|Postponed|Canceled/i.test(g.detail) ? esc(g.detail) : time(g.date);
}

function lineHTML(g) {
  const o = g.odds;
  if (!o || g.state !== 'pre') return '';
  const bits = [];
  if (o.spread != null) bits.push(`${o.spread > 0 ? '+' : ''}${o.spread}`);
  if (o.total != null) bits.push(`O/U ${o.total}`);
  return bits.length ? `<span class="col-line">${esc(bits.join(' · '))}</span>` : '';
}

// One team's schedule table: date, opponent, result or tip time, TV.
function scheduleHTML(games, ids) {
  if (!games.length) return '<p class="muted">The schedule isn\'t posted yet.</p>';
  return `<div class="art-scroll"><table class="col-table">
    <thead><tr><th scope="col">Date</th><th scope="col">Opponent</th><th scope="col">Result / Time</th><th scope="col">TV</th></tr></thead>
    <tbody>${games.map((g) => `<tr${g.state === 'in' ? ' class="hl"' : ''}><td>${day(g.date)}</td><td>${where(g)} ${oppHTML(g, ids)}${g.neutral && g.venue ? `<span class="col-sub">${esc(g.venue)}</span>` : ''}</td><td>${resultHTML(g)}${lineHTML(g)}</td><td>${esc(g.broadcast || '')}</td></tr>`).join('')}</tbody>
  </table></div>`;
}

function newsHTML(items) {
  if (!items?.length) return '';
  return `<ul class="col-news">${items.map((n) => `<li><a href="${esc(n.url)}" target="_blank" rel="noopener">${esc(n.title)}</a><span class="col-sub">${esc(n.source || '')}${n.published ? ` · ${ago(n.published)}` : ''}</span></li>`).join('')}</ul>`;
}

const nextGame = (r) => (r?.games || []).find((g) => g.state !== 'post');
const lastGames = (r, n) => (r?.games || []).filter((g) => g.state === 'post').slice(-n);

function teamCard(t, r) {
  const n = nextGame(r);
  return `<a class="col-card" href="${collegePath(t)}" style="--c1:${esc(r?.color || '#444')}">
    ${r?.logo ? `<img src="${esc(r.logo)}" alt="" width="36" height="36" loading="lazy">` : '<span class="col-logo-ph"></span>'}
    <span class="col-card-main"><b>${rankTag(r?.rank)}${esc(t.short)}</b><span class="col-sub">${esc(r?.record || '')}${r?.standing ? ` · ${esc(r.standing)}` : ` · ${esc(t.conference)}`}</span>
    ${n ? `<span class="col-sub">Next: ${n.home || n.neutral ? 'vs.' : '@'} ${esc(n.opponentAbbr || n.opponent || '')}, ${day(n.date)}</span>` : ''}</span>
  </a>`;
}

// Games involving tri-state teams over the next few days (one row per game, even when two local teams meet).
function upcomingGames(teams, data, days = 1) {
  const ids = byId(teams);
  const today = ymdET(Date.now());
  const until = ymdET(Date.now() + days * 864e5);
  const seen = new Set();
  const rows = [];
  for (const t of teams) {
    for (const g of data.teams?.[t.slug]?.games || []) {
      const d = ymdET(g.date);
      if (d < today || d > until || seen.has(g.id)) continue;
      if (g.state === 'post' && d !== today) continue;
      seen.add(g.id);
      rows.push({ t, g, opp: g.oppId ? ids.get(Number(g.oppId)) : null });
    }
  }
  return rows.sort((a, b) => a.g.date.localeCompare(b.g.date));
}

export function collegeHubHTML(teams, data) {
  if (!data?.teams) return '<div class="panel empty">College basketball data is loading. Check back in a few minutes.</div>';
  const ids = byId(teams);
  const ranked = teams.filter((t) => data.teams[t.slug]?.rank).sort((a, b) => data.teams[a.slug].rank - data.teams[b.slug].rank);
  const games = upcomingGames(teams, data);
  const confs = CONF_ORDER.filter((c) => teams.some((t) => t.conference === c));
  const gameRow = ({ t, g, opp }) => {
    const r = data.teams[t.slug];
    return `<li><span class="col-when">${ymdET(g.date) === ymdET(Date.now()) ? 'Today' : day(g.date)}<br>${g.state === 'pre' ? time(g.date) : g.state === 'in' ? '<span class="col-live">Live</span>' : 'Final'}</span>
      <span class="col-game">${rankTag(r?.rank)}<a href="${collegePath(t)}">${esc(t.short)}</a> ${where(g)} ${oppHTML(g, ids)}
      ${g.state !== 'pre' ? `<b class="col-score">${esc(g.us)}-${esc(g.them)}</b>` : ''}${lineHTML(g)}${g.broadcast ? `<span class="col-sub">${esc(g.broadcast)}</span>` : ''}</span></li>`;
  };
  const news = teams.filter((t) => t.tier === 1).flatMap((t) => (data.teams[t.slug]?.news || []).slice(0, 3).map((n) => ({ ...n, t })))
    .sort((a, b) => Date.parse(b.published || 0) - Date.parse(a.published || 0)).slice(0, 12);
  const ap = data.ap?.teams || [];
  return `<div class="layout"><div class="stack">
    <section class="panel"><div class="section-title"><span>Ranked tri-state teams</span><span class="count">${esc(data.ap?.name || 'AP Top 25')}</span></div>
      ${ranked.length ? `<div class="col-grid">${ranked.map((t) => teamCard(t, data.teams[t.slug])).join('')}</div>` : '<p class="muted">No New York, New Jersey or Connecticut team is in this week\'s AP Top 25.</p>'}</section>
    <section class="panel"><div class="section-title"><span>Games today and tomorrow</span><span class="count">${games.length}</span></div>
      ${games.length ? `<ul class="col-games">${games.map(gameRow).join('')}</ul>` : '<p class="muted">No tri-state games today or tomorrow.</p>'}</section>
    ${confs.map((c) => {
      const ts = teams.filter((t) => t.conference === c);
      return `<section class="panel" id="${esc(c.toLowerCase().replace(/[^a-z0-9]+/g, '-'))}"><div class="section-title"><h2>${esc(c)}</h2><span class="count">${ts.length} tri-state ${ts.length === 1 ? 'team' : 'teams'}</span></div>
        <div class="col-grid">${ts.map((t) => teamCard(t, data.teams[t.slug])).join('')}</div></section>`;
    }).join('')}
  </div><aside class="stack">
    ${news.length ? `<section class="panel"><div class="section-title"><span>Latest news</span></div>${newsHTML(news)}</section>` : ''}
    <section class="panel"><div class="section-title"><span>By state</span></div>
      ${Object.entries(STATES).map(([k, name]) => { const ts = teams.filter((t) => t.state === k); return `<h3 class="col-h3">${name} (${ts.length})</h3><p class="col-links">${ts.map((t) => `<a href="${collegePath(t)}">${esc(t.short)}</a>`).join(' · ')}</p>`; }).join('')}
    </section>
    ${ap.length ? `<section class="panel"><div class="section-title"><span>${esc(data.ap.name || 'AP Top 25')}</span></div><ol class="col-ap">${ap.map((r) => { const local = ids.get(r.id); return `<li${local ? ' class="hl"' : ''}><span class="col-rank">${r.rank}</span>${local ? `<a href="${collegePath(local)}">${esc(r.name)}</a>` : esc(r.name)}<span class="col-sub">${esc(r.record)}</span></li>`; }).join('')}</ol></section>` : ''}
  </aside></div>`;
}

export function collegeTeamHTML(t, teams, data) {
  const r = data?.teams?.[t.slug];
  if (!r) return '<div class="panel empty">This team\'s data is loading. Check back in a few minutes.</div>';
  const ids = byId(teams);
  const n = nextGame(r);
  const last = lastGames(r, 5);
  const mates = teams.filter((x) => x.conference === t.conference && x.slug !== t.slug);
  const sameState = teams.filter((x) => x.state === t.state && x.slug !== t.slug);
  // Other tri-state teams on this season's schedule: the natural next click, and internal links for each page.
  const opps = [...new Map(r.games.filter((g) => g.oppId && ids.get(Number(g.oppId))).map((g) => [g.oppId, ids.get(Number(g.oppId))])).values()].filter((x) => x.slug !== t.slug);
  const facts = [
    r.record && `<li><b>${esc(r.record)}</b><span>Record</span></li>`,
    r.rank && `<li><b>No. ${r.rank}</b><span>${esc(data.ap?.name || 'Top 25')}</span></li>`,
    r.standing && `<li><b>${esc(r.standing.replace(/ in .*/, ''))}</b><span>${esc(t.conference)}</span></li>`,
    r.home && `<li><b>${esc(r.home)}</b><span>Home</span></li>`,
    r.road && `<li><b>${esc(r.road)}</b><span>Away</span></li>`,
  ].filter(Boolean).join('');
  const lastLine = last.length ? last.map((g) => `${g.winner ? 'W' : 'L'} ${where(g)} ${esc(g.opponentAbbr || g.opponent)} ${esc(g.us)}-${esc(g.them)}`).join(' · ') : '';
  return `<div class="layout"><div class="stack">
    <section class="panel col-head" style="--c1:${esc(r.color || '#444')}">
      ${r.logo ? `<img src="${esc(r.logo)}" alt="${esc(t.name)} logo" width="64" height="64">` : ''}
      <div><p class="col-sub">${esc(t.conference)} · ${esc(STATES[t.state] || t.state)}</p><ul class="col-facts">${facts}</ul></div>
    </section>
    ${n ? `<section class="panel"><div class="section-title"><span>Next game</span></div>
      <p class="col-next">${day(n.date)}, ${n.state === 'pre' ? time(n.date) : n.state === 'in' ? '<span class="col-live">Live now</span>' : ''} · ${where(n)} ${oppHTML(n, ids)}${n.venue ? ` · ${esc(n.venue)}` : ''}${n.broadcast ? ` · ${esc(n.broadcast)}` : ''}</p>
      ${lineHTML(n) ? `<p class="col-sub">Line: ${lineHTML(n)}</p>` : ''}</section>` : ''}
    ${lastLine ? `<section class="panel"><div class="section-title"><span>Last ${last.length} games</span></div><p class="col-last">${lastLine}</p></section>` : ''}
    <section class="panel"><div class="section-title"><h2>${esc(t.short)} schedule and results 2026-27</h2><span class="count">${r.games.length} games</span></div>
      ${scheduleHTML(r.games, ids)}<p class="col-sub">Times are Eastern. Lines, when shown, are this team's point spread and the game total from ESPN's sportsbook feed.</p><p class="col-sub">Lines are for information only, not betting advice. 21+ and physically in NY or NJ to bet. Gambling problem? NY: 1-877-8-HOPENY or text HOPENY (467369). NJ: 1-800-GAMBLER.</p></section>
  </div><aside class="stack">
    ${r.news?.length ? `<section class="panel"><div class="section-title"><span>${esc(t.short)} news</span></div>${newsHTML(r.news)}</section>` : ''}
    ${opps.length ? `<section class="panel"><div class="section-title"><span>Tri-state opponents this season</span></div><p class="col-links">${opps.map((x) => `<a href="${collegePath(x)}">${esc(x.short)}<span class="sr-only"> basketball</span></a>`).join(' · ')}</p></section>` : ''}
    ${mates.length ? `<section class="panel"><div class="section-title"><span>More ${esc(t.conference)} teams near you</span></div><div class="col-grid one">${mates.map((x) => teamCard(x, data.teams[x.slug])).join('')}</div></section>` : ''}
    <section class="panel"><div class="section-title"><span>Other ${esc(STATES[t.state] || '')} teams</span></div><p class="col-links">${sameState.map((x) => `<a href="${collegePath(x)}">${esc(x.short)}</a>`).join(' · ')}</p>
      <p><a href="${COLLEGE_PATH}">All tri-state college basketball</a></p></section>
  </aside></div>`;
}

// Structured data for the prerendered pages.
export function collegeTeamLd(t, data, site) {
  const r = data?.teams?.[t.slug];
  const url = site + collegePath(t);
  const team = { '@context': 'https://schema.org', '@type': 'SportsTeam', name: t.name, alternateName: [t.short, t.abbr].filter(Boolean), sport: 'Basketball', url,
    memberOf: { '@type': 'SportsOrganization', name: t.conference }, ...(r?.logo ? { logo: r.logo } : {}),
    sameAs: [`https://www.espn.com/mens-college-basketball/team/_/id/${t.espnId}`] };
  const games = (r?.games || []).filter((g) => g.state !== 'post').slice(0, 20);
  const events = games.length ? { '@context': 'https://schema.org', '@type': 'ItemList', name: `${t.short} upcoming games`,
    itemListElement: games.map((g, i) => ({ '@type': 'ListItem', position: i + 1, item: { '@type': 'SportsEvent', name: g.home ? `${g.opponent} at ${t.short}` : `${t.short} at ${g.opponent}`, startDate: g.date, sport: 'Basketball',
      eventStatus: 'https://schema.org/EventScheduled', ...(g.venue ? { location: { '@type': 'Place', name: g.venue } } : {}),
      homeTeam: { '@type': 'SportsTeam', name: g.home ? t.name : g.opponent }, awayTeam: { '@type': 'SportsTeam', name: g.home ? g.opponent : t.name } } })) } : null;
  return [team, events].filter(Boolean);
}
