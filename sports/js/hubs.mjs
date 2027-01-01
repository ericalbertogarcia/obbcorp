// All-New-York hub pages: "New York Sports Rumors" and "New York Sports News". One page per search intent,
// covering all 11 teams, refreshed with every site update. Shared by the app and scripts/build-pages.mjs.
// Each page has: a "Key points" summary written from the live data, the newest items per team with links to
// the team's own tab, and a short FAQ (also given to search engines as FAQPage data by the page builder).

import { teamPath, nickname, upcomingInjuries } from './seo.mjs';
import { gradeBadge, GRADE_LEGEND, sourceGrade } from './sources.mjs';

const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = (u) => (/^https?:\/\//i.test(u || '') ? esc(u) : '#');
const TZ = 'America/New_York';
const fmt = (iso) => new Date(iso).toLocaleString('en-US', { timeZone: TZ, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const day = (iso) => new Date(iso).toLocaleDateString('en-US', { timeZone: TZ, weekday: 'long', month: 'long', day: 'numeric' });
const DAY = 864e5;

function itemsFor(news, key, filter) {
  return (news || []).filter((n) => n.teams?.includes(key) && filter(n)).sort((a, b) => b.published.localeCompare(a.published));
}

function list(items, limit) {
  return `<ul class="hub-list">${items.slice(0, limit).map((n) => `<li>
    <a href="${safeUrl(n.url)}" target="_blank" rel="noopener">${esc(n.title)}</a>
    <span class="hub-meta">${gradeBadge(n.source)} ${esc(n.source || '')} · <time datetime="${esc(n.published)}">${esc(fmt(n.published))}</time>${n.isInjury ? ' · <span class="badge inj">Injury</span>' : ''}${n.isMove ? ' · <span class="badge tx">Move</span>' : ''}</span>
  </li>`).join('')}</ul>`;
}

const plural = (n, w) => `${n} ${n === 1 ? w : /[^aeiou]y$/.test(w) ? `${w.slice(0, -1)}ies` : `${w}s`}`;

// ── New York Sports Rumors ──
export function rumorsHubFAQ(news, teams) {
  const since = Date.now() - 7 * DAY;
  const counts = teams.map((t) => [t, itemsFor(news, t.key, (n) => n.isRumor && Date.parse(n.published) > since).length]).sort((a, b) => b[1] - a[1]);
  const top = counts.filter(([, c]) => c > 0).slice(0, 3);
  return [
    ['Which New York team has the most trade rumors right now?', top.length
      ? `Over the last seven days the ${top.map(([t, c]) => `${t.full} (${plural(c, 'rumor')})`).join(', ')} have drawn the most trade and signing rumors on ${'NY Sports Bar'}.`
      : 'It has been quiet: no New York team has a trade or signing rumor in the last seven days.'],
    ['Where do these rumors come from?', 'From beat reporters, national insiders, the New York papers, team blogs, ESPN and trade-rumor sites. Every headline links to the original story, and we label rumors separately from done deals so you can tell talk from transactions.'],
    ['How often is this page updated?', 'Every time the site updates: every 10 minutes around New York games, every 30 minutes on game days and at least hourly otherwise.'],
    ['What counts as a rumor?', 'Reports of trade talks, interest, targets, suitors or contract negotiations that have not happened yet. Signed deals, trades and roster moves show up on each team\'s Transactions page instead.'],
    ['Can I get New York sports rumors by email?', 'Yes. The Last Call newsletter sends the biggest rumors, news, scores and injuries for all 11 New York teams. Sign up at the bottom of any page.'],
  ];
}

// "Updated" is the time of the newest story on the page, not when the page was rebuilt.
const stamp = (iso) => (iso ? `<p class="hub-updated">Updated <time datetime="${esc(iso)}">${esc(fmt(iso))}</time> ET</p>` : '');

export function rumorsHubHTML(news, teams, updatedAt) {
  const since = Date.now() - 14 * DAY, week = Date.now() - 7 * DAY;
  const all = (news || []).filter((n) => n.isRumor && Date.parse(n.published) > since);
  const per = teams.map((t) => [t, itemsFor(news, t.key, (n) => n.isRumor && Date.parse(n.published) > since)]);
  const hot = per.map(([t, l]) => [t, l.filter((n) => Date.parse(n.published) > week).length]).filter(([, c]) => c).sort((a, b) => b[1] - a[1]);
  const newest = [...all].sort((a, b) => b.published.localeCompare(a.published)).slice(0, 1);
  const points = [
    `${plural(all.length, 'trade and signing rumor')} across New York's 11 teams in the last two weeks.`,
    all.length ? `${Math.round((all.filter((n) => ['A', 'B'].includes(sourceGrade(n.source))).length / all.length) * 100)}% of them come from national or local beat reporters; the rest are blogs and roundups relaying other reports.` : '',
    hot.length ? `Most talked about this week: ${hot.slice(0, 3).map(([t, c]) => `the <a href="${teamPath(t, 'rumors')}">${esc(t.name)}</a> (${c})`).join(', ')}.` : 'A quiet week on the rumor front for New York teams.',
    ...newest.map((n) => `Latest: <a href="${safeUrl(n.url)}" target="_blank" rel="noopener">${esc(n.title)}</a> (${esc(n.source || '')})`),
  ];
  const faq = rumorsHubFAQ(news, teams);
  const pts = points.filter(Boolean);
  return `<div class="hub">
    ${stamp(newest[0]?.published)}
    <section class="panel hub-key"><h2>Key points</h2><ul>${pts.map((p) => `<li>${p}</li>`).join('')}</ul></section>
    ${GRADE_LEGEND}
    <nav class="hub-jump" aria-label="Jump to a team">${per.map(([t, l]) => `<a href="#${esc(t.key)}" style="--c1:${esc(t.colors[0])}"><span class="sw"></span>${esc(t.name)} <b>${l.length}</b></a>`).join('')}</nav>
    ${per.map(([t, l]) => `<section class="panel hub-team" id="${esc(t.key)}" style="--c1:${esc(t.colors[0])}">
      <h2><a href="${teamPath(t, 'rumors')}">${esc(t.full)} trade rumors</a></h2>
      ${l.length ? list(l, 5) : `<p class="muted">No ${esc(t.name)} trade rumors in the last two weeks.</p>`}
      <p class="hub-more"><a href="${teamPath(t, 'rumors')}">All ${esc(t.name)} rumors</a> · <a href="${teamPath(t, 'moves')}">${esc(t.name)} transactions</a> · <a href="${teamPath(t, 'injuries')}">${esc(t.name)} injuries</a></p>
    </section>`).join('')}
    <section class="panel hub-faq"><h2>Questions fans ask</h2>${faq.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</section>
    <p class="hub-also">Also on NY Sports Bar: <a href="/new-york-sports-news/">New York sports news</a> · <a href="/betting-projector/">Betting Projector</a> · <a href="/touchdown-odds/">TD Scorer Odds</a> · <a href="/takes/">Articles</a></p>
  </div>`;
}

// ── New York Sports News ──
export function newsHubFAQ(news, teams) {
  return [
    ['Where can I find all New York sports news in one place?', 'Right here. NY Sports Bar collects the latest Giants, Jets, Bills, Yankees, Mets, Knicks, Nets, Liberty, Rangers, Islanders and Devils news from beat reporters, ESPN and the New York papers, with links to every original story.'],
    ['How often is New York sports news updated here?', 'Every 10 minutes around New York games, every 30 minutes on game days and at least hourly otherwise.'],
    ['Do you write your own stories?', 'Headlines link to the outlets that reported them. Our own opinion and analysis pieces live in Articles, and our game projections are in the Betting Projector.'],
    ['Where do I find injury news for New York teams?', 'Each team has an injury report page with the latest status for every player, linked below under each team.'],
  ];
}

export function newsHubHTML(news, teams, updatedAt, feedTeams = {}) {
  const since = Date.now() - 3 * DAY;
  const per = teams.map((t) => [t, itemsFor(news, t.key, (n) => Date.parse(n.published) > since)]);
  const all = per.flatMap(([, l]) => l);
  const today = new Date().toLocaleDateString('en-US', { timeZone: TZ });
  const games = teams.map((t) => [t, feedTeams[t.key]?.nextGame]).filter(([, g]) => g && new Date(g.date).toLocaleDateString('en-US', { timeZone: TZ }) === today);
  const inj = all.filter((n) => n.isInjury).length, moves = all.filter((n) => n.isMove).length;
  const busiest = [...per].sort((a, b) => b[1].length - a[1].length)[0];
  const points = [
    `${plural(new Set(all.map((n) => n.url)).size, 'New York sports story')} in the last three days, including ${plural(moves, 'roster move')} and ${plural(inj, 'injury update')}.`,
    games.length ? `Playing today (${esc(day(new Date().toISOString()))}): ${games.map(([t, g]) => `<a href="${teamPath(t)}">${esc(t.name)}</a> ${g.home ? 'vs' : '@'} ${esc(g.opponent)}`).join(', ')}.` : 'No New York team plays today.',
    busiest && busiest[1].length ? `Busiest news team: the <a href="${teamPath(busiest[0])}">${esc(busiest[0].full)}</a>.` : '',
  ].filter(Boolean);
  const faq = newsHubFAQ(news, teams);
  return `<div class="hub">
    ${stamp(all.map((n) => n.published).filter((d) => Date.parse(d) <= Date.now()).sort().pop())}
    <section class="panel hub-key"><h2>Key points</h2><ul>${points.map((p) => `<li>${p}</li>`).join('')}</ul></section>
    <nav class="hub-jump" aria-label="Jump to a team">${per.map(([t]) => `<a href="#${esc(t.key)}" style="--c1:${esc(t.colors[0])}"><span class="sw"></span>${esc(t.name)}</a>`).join('')}</nav>
    ${per.map(([t, l]) => `<section class="panel hub-team" id="${esc(t.key)}" style="--c1:${esc(t.colors[0])}">
      <h2><a href="${teamPath(t)}">${esc(t.full)} news</a></h2>
      ${l.length ? list(l, 5) : `<p class="muted">No ${esc(t.name)} news in the last three days.</p>`}
      <p class="hub-more"><a href="${teamPath(t)}">All ${esc(t.name)} news</a> · <a href="${teamPath(t, 'rumors')}">Rumors</a> · <a href="${teamPath(t, 'injuries')}">Injuries</a> · <a href="${teamPath(t, 'roster')}">Roster</a></p>
    </section>`).join('')}
    <section class="panel hub-faq"><h2>Questions fans ask</h2>${faq.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</section>
    <p class="hub-also">Also on NY Sports Bar: <a href="/new-york-sports-rumors/">New York sports rumors</a> · <a href="/betting-projector/">Betting Projector</a> · <a href="/videos/">Videos</a> · <a href="/podcasts/">Podcasts</a></p>
  </div>`;
}

// ── Trust pages ──
export const TRUST = {
  about: {
    path: '/about/', label: 'About', h1: 'About NY Sports Bar',
    title: 'About NY Sports Bar: New York Sports News, Rumors & Betting Tools',
    description: 'NY Sports Bar is an independent New York sports site covering all 11 local teams: news, trade rumors, injuries, scores, our own articles and data-driven betting tools.',
    body: `<div class="trust">
      <p>NY Sports Bar is an independent site for New York sports fans, built and run in New York. It covers all 11 local pro teams, the Giants, Jets, Bills, Yankees, Mets, Knicks, Nets, Liberty, Rangers, Islanders and Devils, in one place.</p>
      <h2>What we do</h2>
      <ul>
        <li><b>News and rumors, all in one place.</b> We collect headlines from beat reporters, national insiders, the New York papers, team blogs and ESPN, label rumors, injuries and roster moves, and link every story to the outlet that reported it.</li>
        <li><b>Live scores, injuries, rosters and results</b> for every team, refreshed every few minutes around games.</li>
        <li><b>Articles:</b> our own reporting, analysis and opinion, written and approved by our editor.</li>
        <li><b>Betting tools:</b> the Betting Projector, TD Scorer Odds and Betting Calculator, built on published betting math and shown with their honest track record.</li>
        <li><b>Last Call:</b> a newsletter with the biggest rumors, news, scores and injuries.</li>
      </ul>
      <h2 id="ea-garcia">Who's behind it</h2>
      <p><b>E.A. Garcia</b> is the founder and editor of NY Sports Bar and writes its articles. He's a New York sports fan and a designer with 12 years of experience across multiple industries, and he designed and built the site.</p>
      <h2>Independent</h2>
      <p>We're not affiliated with any team, league, sportsbook or media company, and we don't take bets. Logos and team names belong to their owners.</p>
      <p>Read our <a href="/editorial-policy/">editorial policy</a> or <a href="/contact/">contact us</a>.</p>
    </div>`,
  },
  editorial: {
    path: '/editorial-policy/', label: 'Editorial policy', h1: 'Editorial Policy',
    title: 'Editorial Policy | NY Sports Bar',
    description: 'How NY Sports Bar collects and labels news and rumors, writes its articles, builds its betting projections and handles corrections.',
    body: `<div class="trust">
      <h2>Headlines and rumors</h2>
      <p>Headlines come from established outlets and reporters. We show the original headline, the outlet and the time, and every link goes to the original story. We never rewrite someone else's reporting as our own. Stories are labeled automatically as a rumor (talks, interest, targets), a move (signings, trades, roster changes) or an injury. A rumor label means it has not happened yet.</p>
      <h2 id="grades">Source grades</h2>
      <p>Every headline carries a source grade so you can weigh it. <b>A · National</b>: national insiders and major outlets with their own sourcing (ESPN, The Athletic, NFL Network and the like). <b>B · Local beat</b>: the New York papers, local TV and team-dedicated reporters. <b>C · Blog/roundup</b>: fan blogs and rumor roundups that mostly relay someone else's report, where the original report is worth finding. The grade describes the outlet, not the truth of one story.</p>
      <h2>Articles</h2>
      <p>Articles are our own reporting, analysis and opinion. Every piece is reviewed and approved by our editor before it's published, uses facts we can source, and is dated. When the facts change, we update the piece or stop featuring it.</p>
      <h2>Betting tools</h2>
      <p>Our projections come from published methods: team ratings from this season's results, blended with the betting market; expected touchdowns from play-by-play field position; vig removed with standard formulas. We show each model's track record, wins and losses alike. Nothing here is betting advice. You must be 21+ and physically in New York to bet there. Gambling problem? Call 1-877-8-HOPENY or text HOPENY (467369).</p>
      <h2>Videos and podcasts</h2>
      <p>Videos and podcast episodes play from the creators' own channels and feeds, so every view and listen counts for them. Creators can ask to be removed at any time.</p>
      <h2>Corrections</h2>
      <p>If we get something wrong, email <a href="mailto:hellonysportsbar@gmail.com">hellonysportsbar@gmail.com</a>. We fix errors in our own content quickly and note significant corrections on the page.</p>
    </div>`,
  },
  contact: {
    path: '/contact/', label: 'Contact', h1: 'Contact NY Sports Bar',
    title: 'Contact NY Sports Bar',
    description: 'Get in touch with NY Sports Bar: tips, corrections, creator requests and partnerships.',
    body: `<div class="trust">
      <p>Email <a href="mailto:hellonysportsbar@gmail.com">hellonysportsbar@gmail.com</a> for tips, corrections, creator and podcast requests, or partnerships. We read everything.</p>
      <p>For the latest from us, get the <a href="#last-call">Last Call newsletter</a>.</p>
    </div>`,
  },
};

// ── Team Rumors / Injuries pages: key points and FAQ from the live data ──
const keyBox = (points) => `<section class="panel hub-key team-key"><h2>Key points</h2><ul>${points.filter(Boolean).map((p) => `<li>${p}</li>`).join('')}</ul></section>`;
const faqBox = (faq) => `<section class="panel hub-faq"><h2>Questions fans ask</h2>${faq.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</section>`;

export function teamRumorsKey(news, t) {
  const since = Date.now() - 14 * DAY, week = Date.now() - 7 * DAY;
  const list = itemsFor(news, t.key, (n) => n.isRumor && Date.parse(n.published) > since);
  const thisWeek = list.filter((n) => Date.parse(n.published) > week).length;
  const reported = list.filter((n) => ['A', 'B'].includes(sourceGrade(n.source))).length;
  const outlets = [...new Set(list.map((n) => n.source).filter(Boolean))];
  const newest = list[0];
  return keyBox([
    list.length ? `${plural(list.length, `${t.name} trade or signing rumor`)} in the last two weeks, ${thisWeek} of them this week.` : `No new ${esc(t.name)} trade or signing rumors in the last two weeks.`,
    list.length ? `${reported} of ${list.length} come from national or local beat reporters${outlets.length ? `, across ${plural(outlets.length, 'outlet')}` : ''}.` : '',
    newest ? `Newest: <a href="${safeUrl(newest.url)}" target="_blank" rel="noopener">${esc(newest.title)}</a> (${esc(newest.source || '')}, ${esc(fmt(newest.published))})` : '',
    `All New York teams: <a href="/new-york-sports-rumors/">New York sports rumors</a>.`,
  ]);
}
export function teamRumorsFAQ(news, t) {
  const list = itemsFor(news, t.key, (n) => n.isRumor && Date.parse(n.published) > Date.now() - 14 * DAY);
  return [
    [`What are the latest ${t.full} rumors?`, list.length ? `The newest is "${list[0].title}" from ${list[0].source || 'a linked outlet'}. This page lists every ${t.name} trade and signing rumor from the last two weeks, newest first, with a link to each original report.` : `It's quiet right now: no new ${t.name} trade or signing rumors in the last two weeks. New reports appear here as soon as they're published.`],
    [`How reliable are these ${t.name} rumors?`, `Each one carries a source grade: A for national insiders and major outlets, B for New York beat reporters, C for blogs and roundups relaying someone else's report. A rumor is not a done deal until the team announces it.`],
    [`Where do I see ${t.name} moves that actually happened?`, `Signings, trades and roster changes that are official are on the ${t.name} transactions page.`],
    ['How often is this page updated?', 'Every 10 minutes around games, every 30 minutes on game days and at least hourly otherwise.'],
  ];
}

export function teamInjuryKey(info, news, t) {
  const hurt = (info?.roster || []).filter((p) => p.status && !/^active$/i.test(p.status));
  const out = hurt.filter((p) => /out|injured reserve|\bIR\b|IL|suspend|PUP|NFI/i.test(p.status));
  const q = hurt.filter((p) => /questionable|doubtful|day-to-day|probable/i.test(p.status));
  const recent = itemsFor(news, t.key, (n) => n.isInjury && Date.parse(n.published) > Date.now() - 7 * DAY);
  const ng = info?.nextGame;
  return keyBox([
    hurt.length ? `${plural(hurt.length, 'player')} on the ${esc(t.name)} injury report: ${out.length} out or on a list, ${q.length} questionable or day-to-day.` : `No ${esc(t.name)} players are listed with an injury designation right now.`,
    out.length ? `Out: ${out.slice(0, 6).map((p) => `${esc(p.name)} (${esc(p.pos)})`).join(', ')}${out.length > 6 ? ` and ${out.length - 6} more` : ''}.` : '',
    ng && ng.state === 'pre' ? `Next game: ${ng.home ? 'vs' : '@'} ${esc(ng.opponent)}, ${esc(fmt(ng.date))} ET.` : '',
    `${plural(recent.length, `${t.name} injury story`)} in the last seven days.`,
  ]);
}
export function teamInjuryFAQ(info, t) {
  const hurt = (info?.roster || []).filter((p) => p.status && !/^active$/i.test(p.status));
  return [
    [`Who is injured on the ${t.full}?`, hurt.length ? `${hurt.slice(0, 8).map((p) => `${p.name} (${p.pos}, ${p.status})`).join('; ')}${hurt.length > 8 ? `; plus ${hurt.length - 8} more listed below` : ''}.` : `No ${t.name} players currently carry an injury designation.`],
    [`Where does the ${t.name} injury report come from?`, `Player statuses come from the official league injury and roster listings, refreshed every few minutes around games, with the latest injury news from beat reporters linked below.`],
    ['What do the injury designations mean?', 'Out means the player will not play. Doubtful is unlikely, questionable is uncertain, and day-to-day is a short-term issue. Injured reserve and injured list designations keep a player out for a set minimum time.'],
  ];
}
export const teamFaqHTML = faqBox;

// ── Game injury report: both teams, shown on the team's Injuries page in the days before a game ──
const shortDay = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: TZ, month: 'short', day: 'numeric' });
const statusClass = (s) => (/^out|reserve|suspen|injured list|doubtful/i.test(s) ? 'out' : /questionable|day-to-day/i.test(s) ? 'maybe' : '');

function injuryTable(rows, name, practice) {
  if (!rows.length) return `<h3>${esc(name)}</h3><p>No ${esc(name)} players are listed right now.</p>`;
  const today = new Date().toLocaleDateString('en-CA', { timeZone: TZ });
  return `<h3>${esc(name)}</h3><table class="seo-table gi-table"><thead><tr><th>Player</th><th>Injury</th>${practice ? '<th>Practice</th>' : ''}<th>Status</th>${practice ? '' : '<th>Est. return</th>'}</tr></thead><tbody>${rows.map((p) =>
    `<tr><td>${esc(p.name)} <span class="pos">${esc(p.pos)}</span></td><td>${esc(p.injury || '—')}</td>${practice ? `<td>${esc(p.practice || '—')}</td>` : ''}<td class="gi-${statusClass(p.status)}">${esc(p.status || '—')}</td>${practice ? '' : `<td>${p.returns && p.returns >= today ? esc(shortDay(p.returns)) : '—'}</td>`}</tr>`).join('')}</tbody></table>`;
}

export function gameInjuriesHTML(info, t) {
  const up = upcomingInjuries(info);
  if (!up) return '';
  const { g, r } = up;
  const opp = nickname(g.opponent);
  const nfl = t.league === 'NFL';
  // NFL pages show practice status once the week's first report is in, in place of ESPN's rough return dates.
  const practice = nfl && [...r.us, ...r.them].some((p) => p.practice);
  const change = (c) => `<li><b>${esc(c.name)}</b> (${esc(nickname(c.team))}): ${c.practice ? `practice went from ${esc(c.from)} to ${esc(c.to)}` : c.to ? (c.from ? `${esc(c.from)} → ${esc(c.to)}` : `added as ${esc(c.to)}`) : `off the report (was ${esc(c.from)})`} <span class="hub-meta"><time datetime="${esc(c.at)}">${esc(fmt(c.at))}</time></span></li>`;
  return `<section class="panel game-inj"><h2>${esc(t.name)} ${g.home ? 'vs' : 'at'} ${esc(opp)} injury report</h2>
    <p class="hub-meta">${esc(day(g.date))}, ${esc(new Date(g.date).toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' }))} ET${g.venue ? ` · ${esc(g.venue)}` : ''} · Last change: <time datetime="${esc(r.changedAt)}">${esc(fmt(r.changedAt))} ET</time></p>
    ${r.changes?.length ? `<h3>What changed</h3><ul class="gi-changes">${r.changes.slice(0, 8).map(change).join('')}</ul>` : ''}
    ${injuryTable(r.us, t.name, practice)}${injuryTable(r.them, opp, practice)}
    <p class="hub-meta">${practice ? `Practice is each player's latest listed participation this week. DNP: did not practice. Game statuses from ESPN and the league report; practice data from <a href="https://github.com/nflverse/nflverse-data" target="_blank" rel="noopener">nflverse</a> (<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>), adapted by NY Sports Bar${r.practice?.asOf ? `, as of ${esc(fmt(r.practice.asOf))} ET` : ''}.`
      : `Statuses and return estimates from ESPN.${nfl ? " Practice status is added once this week's practice reports are in." : ''}`} They can change up to game time.</p>
  </section>`;
}
