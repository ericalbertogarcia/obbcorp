#!/usr/bin/env node
// Builds the published site into dist/: a copy of sports/ plus a prerendered HTML page for the
// home page and every team view (/new-york-giants/, /new-york-giants/rumors/, …), each with its
// own title, description, canonical URL, social tags and structured data, filled with the latest
// headlines from sports/data/feed.json. Also writes sitemap.xml, robots.txt and 404.html.
// The title strip (#seo-head: breadcrumb, H1, intro) stays put; the browser app replaces the
// prerendered lists in #app with the live view, which carries the same headlines.
// Run after scripts/update-sports.mjs. No dependencies.

import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { podcastsPageHTML } from '../sports/js/podcasts.mjs';
import { projectorPageHTML } from '../sports/js/projector.mjs';
import { videosPageHTML } from '../sports/js/videos.mjs';
import { calculatorPageHTML } from '../sports/js/calculator.mjs';
import { touchdownsPageHTML } from '../sports/js/touchdowns.mjs';
import { rumorsHubHTML, newsHubHTML, TRUST, teamRumorsKey, teamRumorsFAQ, teamInjuryKey, teamInjuryFAQ, teamFaqHTML, gameInjuriesHTML } from '../sports/js/hubs.mjs';
import { barsHTML, barsTeaserHTML, barsFor, MIN_INDEXED_BARS } from '../sports/js/bars.mjs';
import { gradeBadge } from '../sports/js/sources.mjs';
import { injuryNotesHTML, teaserHTML, latestFor, takesIndexHTML, articlePageHTML, articleMeta, articlePath, TAKES_META, TAKES_PATH } from '../sports/js/takes.mjs';
import { SITE_NAME, TAGLINE, TAB_PATHS, INDEXED_TABS, SECTIONS, MOVED, teamPath, teamMeta, teamPageMeta, homeMeta } from '../sports/js/seo.mjs';
import { betResults, resultsRecord } from '../sports/js/espn.mjs';
import { navHTML } from '../sports/js/nav.mjs';
import { COLLEGE_PATH, COLLEGE_META, collegePath, collegeTeamMeta, collegeHubHTML, collegeTeamHTML, collegeTeamLd, STATES } from '../sports/js/college.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'sports');
const OUT = path.join(ROOT, 'dist');
// GitHub Pages serves the site on www (nysportsbar.com redirects there), so URLs in canonicals,
// the sitemap and social tags use www to avoid pointing search engines at a redirect.
const SITE = (process.env.SITE_URL || 'https://www.nysportsbar.com').replace(/\/$/, '');
const TZ = 'America/New_York';

const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = (u) => (/^https?:\/\//i.test(u || '') ? esc(u) : '#');
const jsonLd = (o) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`;
const fmtDate = (iso) => new Date(iso).toLocaleString('en-US', { timeZone: TZ, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const fmtGame = (iso) => new Date(iso).toLocaleString('en-US', { timeZone: TZ, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
const signed = (n) => (n == null ? '' : n === 0 ? 'PK' : n > 0 ? `+${n}` : `${n}`);
const LEAGUE_ORG = { NFL: 'National Football League', MLB: 'Major League Baseball', NBA: 'National Basketball Association', WNBA: "Women's National Basketball Association", NHL: 'National Hockey League' };
const SPORT = { football: 'American football', baseball: 'Baseball', basketball: 'Basketball', hockey: 'Ice hockey' };

// ───────────────────────── page sections ─────────────────────────

function storyList(items, limit = 20, grades = false) {
  if (!items.length) return '<p>No stories yet — check back shortly.</p>';
  return `<ul class="seo-list">${items.slice(0, limit).map((n) => `<li>
    <a href="${safeUrl(n.url)}" target="_blank" rel="noopener">${esc(n.title)}</a>
    <span class="meta">${grades ? gradeBadge(n.source) + ' ' : ''}${esc(n.source)} · <time datetime="${esc(n.published)}">${esc(fmtDate(n.published))}</time></span>
  </li>`).join('')}</ul>`;
}

function gameSentence(t, info) {
  const g = info.nextGame;
  if (!g || g.state === 'post') return '';
  const odds = g.odds;
  const line = odds ? [
    odds.spread != null ? `${t.name} ${signed(odds.spread)}` : '',
    odds.ml != null ? `moneyline ${signed(odds.ml)}` : '',
    odds.total != null ? `over/under ${odds.total}` : '',
  ].filter(Boolean).join(', ') : '';
  return `<p><strong>Next game:</strong> ${g.home ? 'vs' : 'at'} ${esc(g.opponent)}, ${esc(fmtGame(g.date))}${g.broadcast ? ` on ${esc(g.broadcast)}` : ''}${g.venue ? ` at ${esc(g.venue)}` : ''}.${line ? ` Betting line: ${esc(line)} (${esc(odds.provider)}).` : ''}</p>`;
}

function lastGameSentence(t, info) {
  const g = info.lastGame;
  if (!g || g.state !== 'post') return '';
  const res = g.winner === true ? 'beat' : g.winner === false ? 'lost to' : 'played';
  return `<p><strong>Last game:</strong> The ${esc(t.name)} ${res} the ${esc(g.opponent)} ${esc(g.us)}–${esc(g.them)}.</p>`;
}

function intro(t, info) {
  const rec = info.record ? ` The ${esc(t.name)} are ${esc(info.record)}${info.standing ? ` (${esc(info.standing)})` : ''}.` : '';
  return `<p>Follow every ${esc(t.full)} story in one place. ${SITE_NAME} tracks ${esc(t.name)} news from beat reporters, ESPN and the New York papers, plus trade rumors, injury updates, roster moves, live scores and betting odds, refreshed every few minutes.${rec}</p>`;
}

function teamBody(t, tab, feed, articles = [], notes = {}, bars = null) {
  const info = feed.teams?.[t.key] || {};
  const news = (feed.news || []).filter((n) => n.teams?.includes(t.key));
  const meta = teamMeta(t, tab);
  const crumbs = `<nav class="seo-crumbs" aria-label="Breadcrumb"><a href="/">New York Sports</a> › <a href="${teamPath(t)}">${esc(t.full)}</a>${tab !== 'news' ? ` › ${esc(meta.h1.replace(`${t.full} `, ''))}` : ''}</nav>`;
  let body = '';
  if (tab === 'news') {
    body = `${gameSentence(t, info)}${lastGameSentence(t, info)}<h2>Latest ${esc(t.name)} headlines</h2>${storyList(news, 25)}`;
  } else if (tab === 'results') {
    const results = info.results || [];
    const rec = resultsRecord(results);
    const fmt = (a) => `${a[0]}-${a[1]}${a[2] ? `-${a[2]}` : ''}`;
    const abbr = t.espn.toUpperCase();
    body = results.length ? `<p>Over the last ${results.length} games the ${esc(t.name)} are ${fmt(rec.su)} straight up${rec.withLine
      ? `, ${fmt(rec.ats)} against the spread, and ${rec.ou[0]} overs, ${rec.ou[1]} unders${rec.ou[2] ? ` and ${rec.ou[2]} pushes` : ''} on the total` : ''}.</p>
      <h2>Recent ${esc(t.name)} scores</h2>
      <table class="seo-table"><thead><tr><th>Date</th><th>Opponent</th><th>Result</th><th>Spread</th><th>Total</th></tr></thead><tbody>${results.map((g) => {
        const bet = betResults(g.odds, g.us, g.them);
        const res = g.winner === true ? 'W' : g.winner === false ? 'L' : 'T';
        return `<tr><td>${esc(new Date(g.date).toLocaleDateString('en-US', { timeZone: TZ, month: 'short', day: 'numeric' }))}</td><td>${g.home ? 'vs' : 'at'} ${esc(g.opponent)}</td><td>${res} ${esc(g.us)}–${esc(g.them)}</td>
          <td>${bet?.spread ? `${abbr} ${signed(bet.spread.line)}: ${bet.spread.result}` : '—'}</td><td>${bet?.total ? `${bet.total.result} ${bet.total.line}` : '—'}</td></tr>`;
      }).join('')}</tbody></table>` : '<p>No finished games yet this season.</p>';
  } else if (tab === 'rumors') {
    body = `${teamRumorsKey(feed.news, t)}${teaserHTML(latestFor(articles, t.key), t)}<h2>${esc(t.name)} trade and signing rumors</h2>${storyList(news.filter((n) => n.isRumor), 30, true)}<p>Rumors are unconfirmed reports from the outlets linked. <a href="/editorial-policy/#grades">How we grade sources</a>.</p>${teamFaqHTML(teamRumorsFAQ(feed.news, t))}`;
  } else if (tab === 'injuries') {
    const hurt = (info.roster || []).filter((p) => p.status && !/^active$/i.test(p.status));
    body = `${gameInjuriesHTML(info, t)}${teamInjuryKey(info, feed.news, t)}${injuryNotesHTML(notes[t.key], t.name)}<h2>${esc(t.name)} injury report</h2>${hurt.length
      ? `<ul class="seo-list">${hurt.map((p) => `<li>${esc(p.name)} (${esc(p.pos)}) — ${esc(p.status)}</li>`).join('')}</ul>`
      : '<p>No players currently listed with an injury designation.</p>'}
      <h2>${esc(t.name)} injury news</h2>${storyList(news.filter((n) => n.isInjury), 20)}${gameInjuriesHTML(info, t) ? barsTeaserHTML(bars, t) : ''}${teamFaqHTML(teamInjuryFAQ(info, t))}`;
  } else if (tab === 'roster') {
    const roster = info.roster || [];
    body = `<h2>${esc(t.full)} roster</h2>${roster.length
      ? `<table class="seo-table"><thead><tr><th>No.</th><th>Player</th><th>Pos</th><th>Status</th></tr></thead><tbody>${roster
        .slice().sort((a, b) => (+a.jersey || 999) - (+b.jersey || 999))
        .map((p) => `<tr><td>${esc(p.jersey)}</td><td>${esc(p.name)}</td><td>${esc(p.pos)}</td><td>${esc(p.status || (p.group === 'Practice Squad' ? 'Practice squad' : 'Active'))}</td></tr>`).join('')}</tbody></table>`
      : '<p>Roster loading — check back shortly.</p>'}`;
  } else if (tab === 'moves') {
    const moves = (feed.moves || []).filter((m) => m.team === t.key);
    const reported = news.filter((n) => n.isMove);
    body = `<h2>${esc(t.name)} transactions</h2>${moves.length
      ? `<ul class="seo-list">${moves.slice(0, 30).map((m) => `<li>${esc(m.description)} <span class="meta">${esc(m.type)} · <time datetime="${esc(m.date)}">${esc(fmtDate(m.date))}</time></span></li>`).join('')}</ul>`
      : '<p>No official transactions in the last few weeks.</p>'}
      <h2>Reported ${esc(t.name)} moves</h2>${storyList(reported, 20)}`;
  } else if (tab === 'bars') {
    body = barsHTML(bars, t, info);
  } else if (tab === 'articles') {
    const list = articles.filter((a) => a.team === t.key).sort((x, y) => (y.updated || '').localeCompare(x.updated || ''));
    body = `<h2>${esc(t.name)} articles</h2>${list.length ? `<ul class="seo-list">${list.map((a) => `<li><a href="/takes/${esc(a.slug)}/">${esc(a.title)}</a> <span class="meta">${esc(a.author)} · <time datetime="${esc(a.updated)}">${esc(fmtDate(`${a.updated}T12:00:00Z`))}</time></span></li>`).join('')}</ul>` : `<p>No ${esc(t.name)} articles yet. <a href="/takes/">See all NYSB articles</a>.</p>`}`;
  } else if (tab === 'insiders') {
    const posts = (feed.insiders || []).filter((p) => p.teams?.includes(t.key)).slice(0, 25);
    body = posts.length
      ? `<h2>Latest from ${esc(t.name)} reporters</h2>${storyList(posts.map((p) => ({ title: p.text, url: p.url, source: `${p.reporter}, ${p.outlet}`, published: p.published })), 25)}`
      : `<h2>Latest ${esc(t.name)} headlines</h2>${storyList(news, 15)}`;
  } else {
    body = `${gameSentence(t, info)}${lastGameSentence(t, info)}`;
  }
  return { top: `${crumbs}<h1>${esc(meta.h1)}</h1>${intro(t, info)}`, body: `<article class="seo-page">${body}</article>` };
}

function homeBody(teams, feed) {
  const meta = homeMeta(teams);
  const top = `<h1>${esc(meta.h1)}</h1>
    <p>${SITE_NAME} puts New York sports all in one place: breaking news, live scores, trade rumors, injury updates, roster moves and Vegas betting odds for every New York team, pulled from beat reporters, ESPN and the New York papers and refreshed every few minutes.</p>`;
  return { top, body: `<article class="seo-page">${teams.map((t) => {
      const items = (feed.news || []).filter((n) => n.teams?.includes(t.key)).slice(0, 3);
      return `<section><h2><a href="${teamPath(t)}">${esc(t.full)} news</a></h2>${storyList(items, 3)}
        <p><a href="${teamPath(t, 'rumors')}">${esc(t.name)} rumors</a> · <a href="${teamPath(t, 'injuries')}">${esc(t.name)} injury report</a> · <a href="${teamPath(t, 'roster')}">${esc(t.name)} roster</a></p></section>`;
    }).join('')}</article>` };
}

// Footer links on every page: every team and its main sections, for visitors and crawlers alike.
function futuresBody(teams, feed) {
  const byKey = Object.fromEntries(teams.map((t) => [t.key, t]));
  const leagues = Object.entries(feed.futures?.leagues || {}).filter(([, v]) => v?.markets?.length);
  const pct = (p) => `${(p * 100).toFixed(1)}%`;
  const champ = leagues.flatMap(([, v]) => v.markets.filter((m) => m.type === 'winLeague').flatMap((m) => m.ny.map((r) => `${r.name} ${r.odds} to win the ${m.name.replace(/ Winner$/, '')}`)));
  return `<article class="seo-page">
    ${champ.length ? `<p>Current championship odds: ${esc(champ.join('; '))}.</p>` : ''}
    ${leagues.map(([league, v]) => `<section><h2>${esc(league)} futures (${esc(v.season)} season)</h2>
      <ul class="seo-list">${v.markets.flatMap((m) => m.ny.map((r) => `<li>${esc(m.name)}: <a href="${byKey[r.teamKey] ? teamPath(byKey[r.teamKey]) : '/'}">${esc(r.name)}</a> ${esc(r.odds)} <span class="meta">${pct(r.prob)} implied · ranked ${r.rank} of ${m.size} · ${esc(m.provider)}</span></li>`)).join('')}</ul></section>`).join('') || '<p>Futures odds are loading.</p>'}
    <p>Betting odds are for information only. 21+ and physically in NY or NJ to bet. Gambling problem? NY: call 1-877-8-HOPENY or text HOPENY (467369). NJ: call 1-800-GAMBLER.</p></article>`;
}

function footerLinks(teams, college = [], bars = null) {
  const COLLEGE_FOOTER = college.filter((t) => t.tier === 1).map((t) => `<li><a href="/college-basketball/${t.slug}/">${esc(t.name)} basketball: schedule, scores and news</a></li>`).join('');
  return `<h2>New York teams</h2><ul>${teams.map((t) => `<li><a href="${teamPath(t)}">${esc(t.full)}</a>
    <a href="${teamPath(t, 'rumors')}">Rumors</a> <a href="${teamPath(t, 'injuries')}">Injuries</a> <a href="${teamPath(t, 'roster')}">Roster</a>
    <a href="${teamPath(t, 'moves')}">Transactions</a> <a href="${teamPath(t, 'results')}">Results</a>${barsFor(bars, t.key).length ? ` <a href="${teamPath(t, 'bars')}">Bars</a>` : ''}</li>`).join('')}
    <li><a href="${TAKES_PATH}">Articles: analysis and opinion</a></li>
    <li><a href="/college-basketball/">Tri-State College Basketball: NY, NJ and CT teams</a></li>
    ${COLLEGE_FOOTER}
    ${Object.values(SECTIONS).map((s) => `<li><a href="${s.path}">${esc(s.h1)}</a></li>`).join('')}</ul>`;
}

// ───────────────────────── head ─────────────────────────

function head({ title, description, url, noindex, ld, type = 'website', published, modified }) {
  return `<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${esc(url)}">
${noindex ? '<meta name="robots" content="noindex, follow">\n' : '<meta name="robots" content="max-image-preview:large">\n'}<meta property="og:site_name" content="${SITE_NAME}">
<meta property="og:type" content="${type}">
${published ? `<meta property="article:published_time" content="${esc(published)}">\n<meta property="article:modified_time" content="${esc(modified || published)}">\n` : ''}
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${SITE}/og-image.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(description)}">
<meta name="twitter:image" content="${SITE}/og-image.png">
${ld.map(jsonLd).join('\n')}`;
}

function teamLd(t, tab) {
  const url = SITE + teamPath(t);
  const crumbs = [{ name: 'New York Sports', item: `${SITE}/` }, { name: t.full, item: url }];
  if (tab !== 'news') crumbs.push({ name: teamMeta(t, tab).h1, item: SITE + teamPath(t, tab) });
  const meta = teamMeta(t, tab);
  // The page is about the team; it isn't the team. So the SportsTeam sits under `about`, without our URL.
  return [
    { '@context': 'https://schema.org', '@type': 'CollectionPage', name: meta.h1, url: SITE + teamPath(t, tab), description: meta.description,
      isPartOf: { '@type': 'WebSite', name: SITE_NAME, url: `${SITE}/` },
      about: { '@type': 'SportsTeam', name: t.full, sport: SPORT[t.sport], memberOf: { '@type': 'SportsOrganization', name: LEAGUE_ORG[t.league] || t.league } } },
    { '@context': 'https://schema.org', '@type': 'BreadcrumbList',
      itemListElement: crumbs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: c.item })) },
  ];
}

const AUTHOR = { '@context': 'https://schema.org', '@type': 'Person', '@id': `${SITE}/about/#ea-garcia`, name: 'E.A. Garcia', url: `${SITE}/about/#ea-garcia`, jobTitle: 'Founder and editor', worksFor: { '@id': `${SITE}/#org` } };
const HOME_LD = [
  { '@context': 'https://schema.org', '@type': 'WebSite', name: SITE_NAME, alternateName: ['NY Sports Bar: New York Sports News', 'nysportsbar.com'], url: `${SITE}/`, description: TAGLINE },
  { '@context': 'https://schema.org', '@type': 'NewsMediaOrganization', '@id': `${SITE}/#org`, name: SITE_NAME, alternateName: 'NY Sports Bar: New York Sports News', url: `${SITE}/`, logo: `${SITE}/icons/icon-512.png`, email: 'hellonysportsbar@gmail.com',
    description: 'Independent New York sports site: news, trade rumors, injuries, scores, articles and betting tools for all 11 New York teams.',
    publishingPrinciples: `${SITE}/editorial-policy/`, correctionsPolicy: `${SITE}/editorial-policy/`, areaServed: 'New York' },
];

// ───────────────────────── build ─────────────────────────

// Browsers cache CSS/JS for 10 minutes, so a fresh page could run yesterday's script. Every asset URL
// gets ?v=<hash of the code>: the HTML links, and the relative imports between modules.
async function stampAssets() {
  const jsDir = path.join(OUT, 'js');
  const files = (await readdir(jsDir)).filter((f) => /\.m?js$/.test(f)).sort();
  const hash = createHash('sha1');
  for (const f of files) hash.update(await readFile(path.join(jsDir, f)));
  hash.update(await readFile(path.join(OUT, 'css', 'style.css')));
  const v = hash.digest('hex').slice(0, 10);
  for (const f of files) {
    const p = path.join(jsDir, f);
    const src = await readFile(p, 'utf8');
    await writeFile(p, src.replace(/from '(\.\/[\w-]+\.m?js)'/g, `from '$1?v=${v}'`));
  }
  return v;
}

function fill(template, { headHtml, top, body, links, version }) {
  const out = template
    .replace('href="/css/style.css"', `href="/css/style.css?v=${version}"`)
    .replace('src="/js/app.js"', `src="/js/app.js?v=${version}"`)
    .replace(/<title>[\s\S]*?<\/title>\s*<meta name="description"[^>]*>/, headHtml)
    .replace('<div class="seo-head" id="seo-head"></div>', `<div class="seo-head" id="seo-head">${top}</div>`)
    .replace('<main id="app" class="page"></main>', `<main id="app" class="page">${body}</main>`)
    .replace('<nav class="seo-links" aria-label="New York teams"></nav>', `<nav class="seo-links" aria-label="New York teams">${links}</nav>`);
  if (out === template || !out.includes('rel="canonical"')) throw new Error('index.html template markers not found');
  return out;
}

// Google only trusts sitemap dates that match real changes, so each page gets the date of the newest item it
// shows. Pages whose changes carry no date (odds, projections) get none.
function newest(items, field) {
  const times = (items || []).map((x) => Date.parse(x[field])).filter((d) => d <= Date.now());
  return times.length ? new Date(Math.max(...times)).toISOString() : '';
}

function teamLastmod(t, tab, feed, articles = []) {
  const tease = latestFor(articles, t.key);
  const news = (feed.news || []).filter((n) => n.teams?.includes(t.key));
  const moves = (feed.moves || []).filter((m) => m.team === t.key);
  if (tab === 'news') return newest(news, 'published');
  if (tab === 'rumors') return newest([...news.filter((n) => n.isRumor), ...(tease ? [{ published: `${tease.updated}T12:00:00Z` }] : [])], 'published');
  if (tab === 'injuries') return newest([...news.filter((n) => n.isInjury), { published: feed.teams?.[t.key]?.gameInjuries?.changedAt }], 'published');
  if (tab === 'results') return newest(feed.teams?.[t.key]?.results, 'date');
  if (tab === 'articles') return newest(articles.filter((a) => a.team === t.key).map((a) => ({ published: `${a.updated}T12:00:00Z` })), 'published');
  if (tab === 'roster') return newest(moves, 'date');
  if (tab === 'moves') return [newest(moves, 'date'), newest(news.filter((n) => n.isMove), 'published')].sort().pop();
  return '';
}

async function main() {
  let template;
  const teams = JSON.parse(await readFile(path.join(SRC, 'data', 'teams.json'), 'utf8'));
  // Every page ships with the desktop menu's links in its HTML (the app adds the open/close behavior and active states).
  const collegeTeamsForNav = JSON.parse(await readFile(path.join(SRC, 'data', 'college-teams.json'), 'utf8'));
  const bars = JSON.parse(await readFile(path.join(SRC, 'data', 'bars.json'), 'utf8'));
  const menu = navHTML({ teams, collegeTeams: collegeTeamsForNav, bars });
  template = (await readFile(path.join(SRC, 'index.html'), 'utf8'))
    .replace('<div class="nav-lead" id="nav-lead"></div>', `<div class="nav-lead" id="nav-lead">${menu.lead}</div>`)
    .replace('<nav class="nav-side" id="nav-side" aria-label="Sections"></nav>', `<nav class="nav-side" id="nav-side" aria-label="Sections">${menu.side}</nav>`);
  const feed = JSON.parse(await readFile(path.join(SRC, 'data', 'feed.json'), 'utf8'));
  const articles = JSON.parse(await readFile(path.join(SRC, 'data', 'articles.json'), 'utf8'));
  const notes = JSON.parse(await readFile(path.join(SRC, 'data', 'injury-notes.json'), 'utf8'));
  const links = footerLinks(teams, collegeTeamsForNav, bars);

  await rm(OUT, { recursive: true, force: true });
  await cp(SRC, OUT, { recursive: true });
  const version = await stampAssets();

  const pages = [];
  const home = homeMeta(teams);
  const homeHtml = fill(template, { headHtml: head({ ...home, url: `${SITE}/`, ld: HOME_LD }), ...homeBody(teams, feed), links, version });
  await writeFile(path.join(OUT, 'index.html'), homeHtml);
  pages.push({ loc: `${SITE}/`, lastmod: newest(feed.news, 'published') });
  // GitHub Pages serves 404.html for unknown paths; the app then routes by URL like any page.
  await writeFile(path.join(OUT, '404.html'), homeHtml.replace('<link rel="canonical"', '<meta name="robots" content="noindex">\n<link rel="canonical"'));

  const sectionBody = (k) => ({
    projector: () => projectorPageHTML(feed.projector, teams, futuresBody(teams, feed)),
    videos: () => videosPageHTML(feed.videos, teams),
    calculator: () => calculatorPageHTML(),
    touchdowns: () => touchdownsPageHTML(feed.touchdowns, teams),
    podcasts: () => podcastsPageHTML(feed.podcasts, teams),
    rumorsHub: () => rumorsHubHTML(feed.news, teams, freshLastmod.rumorsHub || null),
    newsHub: () => newsHubHTML(feed.news, teams, freshLastmod.newsHub || null, feed.teams),
    about: () => TRUST.about.body,
    editorial: () => TRUST.editorial.body,
    contact: () => TRUST.contact.body,
  }[k] || (() => ''))();
  // Extra structured data for the hubs: the visible FAQ and the list of team sections.
  // (FAQ rich results ended in May 2026, so the FAQ stays visible but carries no FAQPage markup.)
  const faqLd = (faq) => ({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) });
  const hubLd = (s, tab, modified) => ({ '@context': 'https://schema.org', '@type': 'CollectionPage', name: s.h1, url: SITE + s.path, description: s.description, ...(modified ? { dateModified: modified } : {}),
    isPartOf: { '@type': 'WebSite', name: SITE_NAME, url: `${SITE}/` },
    mainEntity: { '@type': 'ItemList', itemListElement: teams.map((t, i) => ({ '@type': 'ListItem', position: i + 1, name: `${t.full} ${tab === 'rumors' ? 'rumors' : 'news'}`, url: SITE + teamPath(t, tab === 'rumors' ? 'rumors' : undefined) })) } });
  const app = (name, desc) => ({ '@context': 'https://schema.org', '@type': 'WebApplication', name, description: desc, applicationCategory: 'SportsApplication', operatingSystem: 'Any', url: SITE + (Object.values(SECTIONS).find((x) => x.h1 === name)?.path || '/'), offers: { '@type': 'Offer', price: 0, priceCurrency: 'USD' }, publisher: { '@id': `${SITE}/#org` } });
  const extraLd = {
    rumorsHub: () => [hubLd(SECTIONS.rumorsHub, 'rumors', freshLastmod.rumorsHub)],
    newsHub: () => [hubLd(SECTIONS.newsHub, undefined, freshLastmod.newsHub)],
    about: () => [{ '@context': 'https://schema.org', '@type': 'AboutPage', url: `${SITE}/about/`, name: SECTIONS.about.h1, mainEntity: { '@id': `${SITE}/#org` } }, HOME_LD[1], AUTHOR],
    editorial: () => [{ '@context': 'https://schema.org', '@type': 'WebPage', url: `${SITE}/editorial-policy/`, name: 'Editorial Policy', publisher: { '@id': `${SITE}/#org` } }],
    calculator: () => [app(SECTIONS.calculator.h1, SECTIONS.calculator.description)],
    projector: () => [app(SECTIONS.projector.h1, SECTIONS.projector.description)],
    touchdowns: () => [app(SECTIONS.touchdowns.h1, SECTIONS.touchdowns.description)],
  };
  // lastmod = when the page's main content last changed, never build time. Static pages carry none.
  // The projector and TD odds are rebuilt every run, but their inputs only really change when a covered team
  // finishes a game, so that's their date (a run-time stamp would change every 10 minutes and teach Google to
  // ignore our dates).
  const lastFinal = (leagues) => newest(teams.filter((t) => leagues.includes(t.league)).map((t) => feed.teams?.[t.key]?.lastGame).filter((g) => g?.state === 'post'), 'date');
  const freshLastmod = { rumorsHub: newest((feed.news || []).filter((n) => n.isRumor), 'published'), newsHub: newest(feed.news, 'published'),
    projector: lastFinal(['NFL', 'NBA', 'NHL']), touchdowns: lastFinal(['NFL']), videos: feed.videos?.items?.[0]?.published, podcasts: newest(feed.podcasts?.episodes || [], 'published') };

  for (const [k, s] of Object.entries(SECTIONS)) {
    const crumbs = `<nav class="seo-crumbs" aria-label="Breadcrumb"><a href="/">New York Sports</a> › ${esc(s.h1)}</nav>`;
    const html = fill(template, {
      headHtml: head({ ...s, url: SITE + s.path, ld: [{ '@context': 'https://schema.org', '@type': 'BreadcrumbList',
        itemListElement: [{ '@type': 'ListItem', position: 1, name: 'New York Sports', item: `${SITE}/` }, { '@type': 'ListItem', position: 2, name: s.h1, item: SITE + s.path }] }, ...(extraLd[k]?.() || [])], modified: freshLastmod[k] }),
      top: `${crumbs}<h1>${esc(s.h1)}</h1><p>${esc(s.description)}</p>`,
      body: sectionBody(k),
      links,
      version,
    });
    await mkdir(path.join(OUT, s.path), { recursive: true });
    await writeFile(path.join(OUT, s.path, 'index.html'), html);
    pages.push({ loc: SITE + s.path, lastmod: freshLastmod[k] });
  }

  for (const t of teams) {
    for (const tab of Object.keys(TAB_PATHS)) {
      const p = teamPath(t, tab);
      const noindex = !INDEXED_TABS.includes(tab) && !(tab === 'articles' && articles.some((a) => a.team === t.key)) && !(tab === 'bars' && barsFor(bars, t.key).length >= MIN_INDEXED_BARS);
      const html = fill(template, {
        headHtml: head({ ...teamPageMeta(t, tab, feed.teams?.[t.key]), url: SITE + p, noindex, ld: teamLd(t, tab) }),
        ...teamBody(t, tab, feed, articles, notes, bars),
        links,
        version,
      });
      await mkdir(path.join(OUT, p), { recursive: true });
      await writeFile(path.join(OUT, p, 'index.html'), html);
      if (!noindex) pages.push({ loc: SITE + p, lastmod: tab === 'bars' ? `${bars.checked}T12:00:00Z` : teamLastmod(t, tab, feed, articles) });
    }
  }

  // Old addresses forward to where their content lives now. GitHub Pages can't send real redirects, so each is a
  // small page with a canonical link and an instant refresh, which search engines treat as a move.
  for (const [from, to] of Object.entries(MOVED)) {
    await mkdir(path.join(OUT, from), { recursive: true });
    await writeFile(path.join(OUT, from, 'index.html'), `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Moved | ${SITE_NAME}</title>
<link rel="canonical" href="${SITE + to}"><meta http-equiv="refresh" content="0; url=${to}">
<script>location.replace(${JSON.stringify(to)} + location.search + location.hash)</script></head>
<body><p>This page moved to <a href="${to}">${SITE + to}</a>.</p></body></html>\n`);
  }

  // Takes: an index plus a permanent page for every piece.
  const crumbLd = (items) => ({ '@context': 'https://schema.org', '@type': 'BreadcrumbList',
    itemListElement: items.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: c.item })) });
  const pieceDay = (a) => `${a.updated}T12:00:00Z`;
  await mkdir(path.join(OUT, TAKES_PATH), { recursive: true });
  await writeFile(path.join(OUT, TAKES_PATH, 'index.html'), fill(template, {
    headHtml: head({ ...TAKES_META, url: SITE + TAKES_PATH, ld: [crumbLd([{ name: 'New York Sports', item: `${SITE}/` }, { name: 'Articles', item: SITE + TAKES_PATH }])] }),
    top: `<nav class="seo-crumbs" aria-label="Breadcrumb"><a href="/">New York Sports</a> › Articles</nav><h1>${esc(TAKES_META.h1)}</h1><p>${esc(TAKES_META.description)}</p>`,
    body: takesIndexHTML(articles, teams),
    links,
    version,
  }));
  pages.push({ loc: SITE + TAKES_PATH, lastmod: newest(articles.map((a) => ({ d: pieceDay(a) })), 'd') });
  for (const a of articles) {
    const t = teams.find((x) => x.key === a.team);
    const meta = articleMeta(a, t);
    const url = SITE + articlePath(a);
    const ld = [
      { '@context': 'https://schema.org', '@type': a.kind === 'numbers' ? 'Article' : a.kind === 'explainer' ? 'NewsArticle' : 'OpinionNewsArticle', headline: a.title, description: meta.description,
        datePublished: a.published || a.updated, dateModified: a.updated, image: `${SITE}/og-image.png`,
        author: a.kind === 'numbers' ? { '@type': 'Organization', name: SITE_NAME, url: `${SITE}/` } : a.author === 'NYSB Staff' ? { '@type': 'Organization', name: 'NYSB Staff', url: `${SITE}/about/`, parentOrganization: { '@id': `${SITE}/#org` } } : a.author === AUTHOR.name ? { '@type': 'Person', '@id': AUTHOR['@id'], name: a.author, url: AUTHOR.url } : { '@type': 'Person', name: a.author },
        publisher: { '@type': 'NewsMediaOrganization', '@id': `${SITE}/#org`, name: SITE_NAME, url: `${SITE}/`, logo: { '@type': 'ImageObject', url: `${SITE}/icons/icon-512.png` } },
        mainEntityOfPage: url, ...(t ? { about: { '@type': 'SportsTeam', name: t.full } } : {}) },
      crumbLd([{ name: 'New York Sports', item: `${SITE}/` }, { name: 'Articles', item: SITE + TAKES_PATH }, { name: a.title, item: url }]),
    ];
    await mkdir(path.join(OUT, articlePath(a)), { recursive: true });
    await writeFile(path.join(OUT, articlePath(a), 'index.html'), fill(template, {
      headHtml: head({ ...meta, url, ld, type: 'article', published: a.published || a.updated, modified: a.updated }),
      top: `<nav class="seo-crumbs" aria-label="Breadcrumb"><a href="/">New York Sports</a> › <a href="${TAKES_PATH}">Articles</a></nav><h1 class="art-h1">${esc(a.title)}</h1>`,
      body: articlePageHTML(a, articles, teams, teamPath),
      links,
      version,
    }));
    pages.push({ loc: url, lastmod: pieceDay(a) });
  }

  // College basketball: the tri-state hub and one page per team (37 D1 programs in NY, NJ and CT).
  const collegeTeams = JSON.parse(await readFile(path.join(SRC, 'data', 'college-teams.json'), 'utf8'));
  const collegeData = await readFile(path.join(SRC, 'data', 'college.json'), 'utf8').then(JSON.parse).catch(() => null);
  // Each college page's date is its latest final or headline, not the time the data was fetched.
  const colLastmod = (slug) => { const r = collegeData?.teams?.[slug]; return r ? [newest((r.games || []).filter((g) => g.state === 'post'), 'date'), newest(r.news || [], 'published')].sort().pop() || '' : ''; };
  const colDay = collegeTeams.map((t) => colLastmod(t.slug)).sort().pop() || '';
  const colCrumbs = (t) => `<nav class="seo-crumbs" aria-label="Breadcrumb"><a href="/">New York Sports</a> › ${t ? `<a href="${COLLEGE_PATH}">College Basketball</a> › ${esc(t.short)}` : 'College Basketball'}</nav>`;
  await mkdir(path.join(OUT, COLLEGE_PATH), { recursive: true });
  await writeFile(path.join(OUT, COLLEGE_PATH, 'index.html'), fill(template, {
    headHtml: head({ ...COLLEGE_META, url: SITE + COLLEGE_PATH, noindex: !collegeData, ld: [
      crumbLd([{ name: 'New York Sports', item: `${SITE}/` }, { name: 'College Basketball', item: SITE + COLLEGE_PATH }]),
      { '@context': 'https://schema.org', '@type': 'CollectionPage', name: COLLEGE_META.h1, url: SITE + COLLEGE_PATH,
        mainEntity: { '@type': 'ItemList', itemListElement: collegeTeams.map((t, i) => ({ '@type': 'ListItem', position: i + 1, name: t.name, url: SITE + collegePath(t) })) } },
    ] }),
    top: `${colCrumbs()}<h1>${esc(COLLEGE_META.h1)}</h1><p>${esc(COLLEGE_META.description)}</p>`,
    body: collegeHubHTML(collegeTeams, collegeData) + `<nav class="seo-links"><h2>Every tri-state team</h2>${Object.entries(STATES).map(([k, name]) => `<h3>${name}</h3><ul>${collegeTeams.filter((t) => t.state === k).map((t) => `<li><a href="${collegePath(t)}">${esc(t.name)} basketball</a></li>`).join('')}</ul>`).join('')}</nav>`,
    links,
    version,
  }));
  if (collegeData) pages.push({ loc: SITE + COLLEGE_PATH, lastmod: colDay });
  for (const t of collegeTeams) {
    const meta = collegeTeamMeta(t);
    const url = SITE + collegePath(t);
    const has = !!collegeData?.teams?.[t.slug]?.games?.length;
    await mkdir(path.join(OUT, collegePath(t)), { recursive: true });
    await writeFile(path.join(OUT, collegePath(t), 'index.html'), fill(template, {
      headHtml: head({ ...meta, url, noindex: !has, ld: [
        ...collegeTeamLd(t, collegeData, SITE),
        crumbLd([{ name: 'New York Sports', item: `${SITE}/` }, { name: 'College Basketball', item: SITE + COLLEGE_PATH }, { name: t.name, item: url }]),
      ] }),
      top: `${colCrumbs(t)}<h1>${esc(meta.h1)}</h1><p>${esc(meta.description)}</p>`,
      body: collegeTeamHTML(t, collegeTeams, collegeData),
      links,
      version,
    }));
    if (has) pages.push({ loc: url, lastmod: colLastmod(t.slug) });
  }

  await writeFile(path.join(OUT, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${pages.map((p) => `  <url><loc>${p.loc}</loc>${p.lastmod ? `<lastmod>${p.lastmod}</lastmod>` : ''}</url>`).join('\n')}
</urlset>
`);
  // Google News sitemap: only our own articles from the last two days.
  const fresh = articles.filter((a) => Date.now() - Date.parse(a.published || a.updated) < 2 * 864e5);
  await writeFile(path.join(OUT, 'news-sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">
${fresh.map((a) => `  <url><loc>${SITE + articlePath(a)}</loc><news:news><news:publication><news:name>${SITE_NAME}</news:name><news:language>en</news:language></news:publication><news:publication_date>${esc(a.published || a.updated)}</news:publication_date><news:title>${esc(a.title)}</news:title></news:news></url>`).join('\n')}
</urlset>
`);
  await writeFile(path.join(OUT, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\nSitemap: ${SITE}/news-sitemap.xml\n`);
  console.log(`built ${pages.length} indexable pages (+ ${teams.length * (Object.keys(TAB_PATHS).length - INDEXED_TABS.length)} noindex) into dist/`);
}

main().catch((err) => { console.error(err); process.exit(1); });
