// Signed opinion pieces and unsigned "by the numbers" pieces (kind: "numbers"). Each lives for good at its own page,
// /takes/<slug>/, listed at /takes/. A team's newest piece is also teased at the top of its rumors page.
// Text lives in sports/data/articles.json, newest first. Shared by the app and scripts/build-pages.mjs so both draw the same thing.

const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Supports [text](https://link), **bold** and "## Subheading"; everything else is plain text.
const inline = (s) => esc(s)
  .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
  .replace(/\[([^\]]+)\]\((\/[^)\s]*)\)/g, '<a href="$2">$1</a>')
  .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');

const longDate = (day) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

// Injury details go out of date quickly, so a rundown nobody has updated in this long stops showing.
const NOTES_MAX_AGE_DAYS = 14;

// Factual rundown for a team's injuries page, from sports/data/injury-notes.json.
export function injuryNotesHTML(notes, teamName) {
  if (!notes || Date.now() - Date.parse(`${notes.updated}T12:00:00Z`) > NOTES_MAX_AGE_DAYS * 864e5) return '';
  return `<section class="panel inj-notes">
    <div class="section-title"><span>${esc(teamName)} injuries: who's out and when they're back</span></div>
    <ul>${notes.items.map((i) => `<li><div><b>${esc(i.name)}</b> <span class="pos">${esc(i.pos)}</span></div><span class="back">${esc(i.back)}</span><p>${inline(i.text)}</p></li>`).join('')}</ul>
    <p class="take-note">As of <time datetime="${esc(notes.updated)}">${esc(longDate(notes.updated))}</time>. Return dates are estimates and can change. Put together by NY Sports Bar with AI help.</p>
  </section>`;
}

// The founder's byline links to his bio on the About page.
const byName = (name) => (name === 'E.A. Garcia' ? `<a href="/about/#ea-garcia" rel="author">${esc(name)}</a>` : esc(name));

export const TAKES_PATH = '/takes/';
export const articlePath = (a) => `${TAKES_PATH}${a.slug}/`;
export const TAKES_META = {
  title: 'Articles: New York Sports Analysis & Opinion | NY Sports Bar',
  h1: 'Articles',
  description: 'Articles, opinion and by-the-numbers analysis on the Giants, Jets, Bills, Yankees, Mets, Knicks, Nets, Liberty, Devils, Rangers and Islanders, with every fact linked to its source.',
};
export function articleMeta(a, team) {
  return { title: `${a.title} | NY Sports Bar`, h1: a.title, description: a.description || `${team ? team.full : 'New York sports'}: ${a.title}` };
}

const byNewest = (list) => [...(list || [])].sort((x, y) => (y.published || y.updated).localeCompare(x.published || x.updated));

// How long a team's newest piece stays teased on its rumors page; after that the page leads with the rumors.
const TEASE_DAYS = 21;
export function latestFor(articles, teamKey) {
  // "tease": false keeps a piece off the rumors page (it still has its own page), e.g. once events have moved past it.
  const a = byNewest(articles).find((x) => x.team === teamKey && x.tease !== false);
  return a && Date.now() - Date.parse(`${a.updated}T12:00:00Z`) <= TEASE_DAYS * 864e5 ? a : null;
}

// Opinion pieces (no kind), "numbers" pieces, and "explainer" pieces: signed, informational, no verdict.
export const kindLabel = (a) => (a.kind === 'numbers' ? 'By the numbers' : a.kind === 'explainer' ? 'Article' : 'Opinion');

const firstText = (a) => (a.kind === 'numbers' ? a.intro : (a.body || []).find((p) => typeof p === 'string' && !p.startsWith('## ')) || '');

// A body item can also be a data table: { table: { caption, head: [...], rows: [[...]], hl: rowIndex, note } }.
const tableHTML = ({ caption = '', head = [], rows = [], hl, note = '' }) => `<figure class="art-table">
      <div class="art-scroll"><table>${caption ? `<caption>${inline(caption)}</caption>` : ''}
        <thead><tr>${head.map((h, i) => `<th scope="col"${i ? ' class="num"' : ''}>${esc(h)}</th>`).join('')}</tr></thead>
        <tbody>${rows.map((r, ri) => `<tr${ri === hl ? ' class="hl"' : ''}>${r.map((c, i) => (i ? `<td class="num">${inline(String(c))}</td>` : `<th scope="row">${inline(String(c))}</th>`)).join('')}</tr>`).join('')}</tbody>
      </table></div>${note ? `<figcaption>${inline(note)}</figcaption>` : ''}
    </figure>`;
// Or a bar chart of one measure: { chart: { caption, rows: [{ label, sub, value }], hl: rowIndex, note } }. One row is
// highlighted and the rest stay gray; every bar carries its value, so the chart reads without color.
const chartHTML = ({ caption = '', rows = [], hl, dec = 1, note = '' }) => {
  const max = Math.max(...rows.map((r) => r.value));
  return `<figure class="art-chart"><div class="art-chart-in"><div class="ac-title">${esc(caption)}</div><ol>${rows.map((r, i) => `<li${i === hl ? ' class="hl"' : ''}>
        <span class="ac-label">${esc(r.label)}${r.sub ? ` <small>${esc(r.sub)}</small>` : ''}</span><span class="ac-bar"><i style="width:${((r.value / max) * 100).toFixed(1)}%"></i><b>${esc(r.value.toFixed(dec))}</b></span></li>`).join('')}</ol></div>${note ? `<figcaption>${inline(note)}</figcaption>` : ''}</figure>`;
};
const isList = (p) => p.split('\n').every((l) => l.startsWith('- '));
const bodyItem = (p) => (typeof p === 'object' && p?.table ? tableHTML(p.table)
  : typeof p === 'object' && p?.chart ? chartHTML(p.chart)
  : p.startsWith('## ') ? `<h3>${esc(p.slice(3))}</h3>`
  : isList(p) ? `<ul class="art-list">${p.split('\n').map((l) => `<li>${inline(l.slice(2))}</li>`).join('')}</ul>`
  : `<p>${inline(p)}</p>`);

// Every outside link in a piece, listed once at the end under its publication's name, for credibility.
const PUBS = { 'espn.com': 'ESPN', 'nfl.com': 'NFL.com', 'nba.com': 'NBA.com', 'nbcsports.com': 'NBC Sports', 'cbssports.com': 'CBS Sports', 'si.com': 'Sports Illustrated',
  'sports.yahoo.com': 'Yahoo Sports', 'yahoo.com': 'Yahoo Sports', 'foxsports.com': 'FOX Sports', 'foxnews.com': 'Fox News', 'nypost.com': 'New York Post', 'nydailynews.com': 'New York Daily News',
  'newsday.com': 'Newsday', 'nytimes.com': 'The New York Times', 'theathletic.com': 'The Athletic', 'sny.tv': 'SNY', 'bigblueview.com': 'Big Blue View', 'ganggreennation.com': 'Gang Green Nation',
  'newyorkjets.com': 'NewYorkJets.com', 'giants.com': 'Giants.com', 'steelers.com': 'Steelers.com', 'pro-football-reference.com': 'Pro Football Reference', 'basketball-reference.com': 'Basketball Reference',
  'spotrac.com': 'Spotrac', 'overthecap.com': 'Over The Cap', 'profootballrumors.com': 'Pro Football Rumors', 'hoopsrumors.com': 'Hoops Rumors', 'bleacherreport.com': 'Bleacher Report',
  'tsn.ca': 'TSN', 'thescore.com': 'theScore', 'abc7ny.com': 'ABC7 New York', 'clutchpoints.com': 'ClutchPoints', 'profootballnetwork.com': 'Pro Football Network', 'larrybrownsports.com': 'Larry Brown Sports',
  'heavy.com': 'Heavy', 'statpro.io': 'StatPro', 'leaguestation.com': 'LeagueStation', 'sticktothemodel.com': 'Stick to the Model', 'atozsports.com': 'A to Z Sports', 'msn.com': 'MSN',
  'en.wikipedia.org': 'Wikipedia', 'wikipedia.com': 'Wikipedia', 'pro-football-reference': 'Pro Football Reference', 'profootballhof.com': 'Pro Football Hall of Fame', 'biography.com': 'Biography.com',
  'thehillnews.org': 'The Hill News', 'profootballsidekick.com': 'Pro Football Sidekick', 'jetsxfactor.com': 'Jets X-Factor', 'nflmockdraftdatabase.com': 'NFL Mock Draft Database',
  'playoffpicture.org': 'PlayoffPicture.org', 'nbcnewyork.com': 'NBC New York', 'wane.com': 'WANE', 'rotowire.com': 'RotoWire', 'theaf1.com': 'Arena Football One', 'statscrew.com': 'Stats Crew',
  'legionreport.com': 'Legion Report', 'defirate.com': 'DeFi Rate', 'tldrdailynews.com': 'TLDR Daily News', 'patspulpit.com': "Pat's Pulpit", 'athlonsports.com': 'Athlon Sports' };
const pubOf = (url) => { let h = ''; try { h = new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } return PUBS[h] || PUBS[h.split('.').slice(-2).join('.')] || h; };
// Most sports sites put the headline in the address ("/jets-players-rave-about-cade-klubnik"); use it as the title.
const titleOf = (url) => {
  let path = '';
  try { path = new URL(url).pathname; } catch { return ''; }
  const seg = path.split('/').filter(Boolean).reverse().find((x) => (x.match(/[a-z]+/gi) || []).length >= 3 && /-/.test(x)) || '';
  const words = seg.replace(/\.(html?|aspx?)$/i, '').split('-').filter((w) => w && !/^\d{4,}$/.test(w) && !/^[a-z0-9]{8,}$/i.test(w) || /^[a-z]+$/i.test(w));
  const clean = words.filter((w) => !/^(s1|ar|onsi|n1|amp)$/i.test(w) && !/^\d{6,}$/.test(w) && !/^[a-z0-9]*\d[a-z0-9]*$/i.test(w) || /^\d{1,4}$/.test(w));
  if (clean.length < 3) return '';
  const small = new Set(['a', 'an', 'and', 'at', 'by', 'for', 'in', 'of', 'on', 'or', 'the', 'to', 'vs', 'with']);
  const fix = { qb: 'QB', rb: 'RB', wr: 'WR', te: 'TE', nfl: 'NFL', nba: 'NBA', nfc: 'NFC', afc: 'AFC', ot: 'OT', td: 'TD', mcl: 'MCL', ats: 'ATS', ufl: 'UFL', mvp: 'MVP', mnf: 'MNF', espn: 'ESPN', uconn: 'UConn' };
  return clean.join(' ').replace(/\.amp$/i, '').replace(/ (t|s|re|ll|d|ve) /g, "'$1 ").split(' ')
    .map((w, i) => fix[w.toLowerCase()] || (i && small.has(w.toLowerCase()) ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1))).join(' ');
};
export function sourcesOf(take) {
  const texts = [];
  for (const p of take.body || []) {
    if (typeof p === 'string') texts.push(p);
    else if (p?.chart) texts.push(p.chart.note || '');
    else if (p?.table) texts.push(p.table.note || '', p.table.caption || '', ...(p.table.rows || []).flat().map(String));
  }
  const seen = new Map();
  for (const t of texts) for (const m of t.matchAll(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g)) if (!seen.has(m[2])) seen.set(m[2], m[1].replace(/\*\*/g, ''));
  const cite = take.cite || {};
  return [...seen].map(([url, label]) => ({ url, label: cite[url]?.title || titleOf(url) || label, pub: cite[url]?.pub || pubOf(url), author: cite[url]?.author || '' }));
}
// MLA-style Works Cited: "Title." Publication, URL. Accessed date. Alphabetical by title, hanging indent.
// (We don't store each source's author or publish date, so entries start with the title, as MLA allows.)
const MONTHS = ['Jan.', 'Feb.', 'Mar.', 'Apr.', 'May', 'June', 'July', 'Aug.', 'Sept.', 'Oct.', 'Nov.', 'Dec.'];
const mlaDate = (day) => { const d = new Date(`${day}T12:00:00Z`); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
const bareUrl = (u) => u.replace(/^https?:\/\//, '').replace(/\/$/, '');
const sourcesHTML = (take) => {
  const key = (x) => (x.author || x.label).replace(/^\W+/, '');
  const list = sourcesOf(take).sort((a, b) => key(a).localeCompare(key(b)));
  const seen = take.updated || take.published;
  return list.length ? `<section class="art-sources"><h3>Works Cited</h3><ul>${list.map((x) => `<li>${x.author ? `${esc(x.author.replace(/\.$/, ''))}. ` : ''}\u201c${esc(x.label.replace(/[.\s]+$/, ''))}.\u201d <i>${esc(x.pub)}</i>, <a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(bareUrl(x.url))}</a>. Accessed ${esc(mlaDate(seen))}.</li>`).join('')}</ul></section>` : '';
};

// Short version for a team's rumors page, pointing to the full piece.
export function teaserHTML(a, team) {
  if (!a) return '';
  const all = team ? `<a href="${TAKES_PATH}#${esc(team.key)}">All ${esc(team.name)} articles</a>` : '';
  return `<article class="panel take">
    <div class="section-title"><span>${a.kind === 'numbers' ? 'By the numbers' : 'Where it stands'}</span>${a.kind === 'numbers' ? '' : `<span class="count">${kindLabel(a)}</span>`}</div>
    <h2><a href="${articlePath(a)}">${esc(a.title)}</a></h2>
    <p class="take-by">${a.kind === 'numbers' ? esc(a.author) : `By <b>${byName(a.author)}</b>`} · <time datetime="${esc(a.updated)}">${esc(longDate(a.updated))}</time></p>
    <p>${inline(firstText(a))}</p>
    <p class="take-more"><a class="btn-link" href="${articlePath(a)}">Read the full ${a.kind === 'numbers' ? 'breakdown' : a.kind === 'explainer' ? 'story' : 'take'}</a>${all}</p>
  </article>`;
}

// A list of pieces, for /takes/ and the bottom of each piece.
export function articleListHTML(list, teamsByKey) {
  if (!list.length) return '<p class="muted">Nothing here yet.</p>';
  return `<ul class="take-list">${list.map((a) => {
    const t = teamsByKey[a.team];
    return `<li${t ? ` style="--c1:${esc(t.colors[0])};--c2:${esc(t.colors[1])}"` : ''}><a href="${articlePath(a)}"><span class="tl-team">${t ? `<span class="sw"></span>${esc(t.name)}` : 'New York'} · ${kindLabel(a)}</span>
      <span class="tl-title">${esc(a.title)}</span><span class="tl-meta">${esc(a.author)} · ${esc(longDate(a.updated))}</span></a></li>`;
  }).join('')}</ul>`;
}

export function takesIndexHTML(articles, teams) {
  const byKey = Object.fromEntries(teams.map((t) => [t.key, t]));
  const list = byNewest(articles);
  const teamsWith = teams.filter((t) => list.some((a) => a.team === t.key));
  return `<section class="panel"><div class="section-title"><span>Latest</span><span class="count">${list.length}</span></div>${articleListHTML(list.slice(0, 12), byKey)}</section>
    ${teamsWith.map((t) => `<section class="panel" id="${esc(t.key)}"><div class="section-title"><span>${esc(t.full)}</span></div>${articleListHTML(list.filter((a) => a.team === t.key), byKey)}</section>`).join('')}`;
}

// The full piece on its own page, with links back to the team and to more pieces.
export function articlePageHTML(a, articles, teams, teamPathFn) {
  const byKey = Object.fromEntries(teams.map((t) => [t.key, t]));
  const t = byKey[a.team];
  const more = byNewest(articles).filter((x) => x.slug !== a.slug);
  const same = more.filter((x) => x.team === a.team).slice(0, 4);
  const other = more.filter((x) => x.team !== a.team).slice(0, 4);
  const teamLinks = t ? `<p class="take-more">More on the ${esc(t.name)}: <a href="${teamPathFn(t, 'rumors')}">rumors</a> · <a href="${teamPathFn(t, 'injuries')}">injuries</a> · <a href="${teamPathFn(t)}">latest news</a></p>` : '';
  return `<div class="layout"><div class="stack">${takeHTML(a, { onPage: true })}${teamLinks}</div>
    <aside class="stack">${same.length ? `<section class="panel"><div class="section-title"><span>More ${esc(t?.name || '')} articles</span></div>${articleListHTML(same, byKey)}</section>` : ''}
    ${other.length ? `<section class="panel"><div class="section-title"><span>Around New York</span></div>${articleListHTML(other, byKey)}</section>` : ''}
    <p><a href="${TAKES_PATH}">All articles</a></p></aside></div>`;
}

// onPage: the piece is the page itself, so its title is already the page's H1.
export function takeHTML(take, { onPage = false } = {}) {
  if (!take) return '';
  const date = longDate(take.updated);
  if (take.kind === 'numbers') return `<article class="panel take">
    <div class="section-title"><span>By the numbers</span></div>
    ${onPage ? '' : `<h2>${esc(take.title)}</h2>`}
    <p class="take-by">${esc(take.author)} · <time datetime="${esc(take.updated)}">${esc(date)}</time></p>
    <p>${inline(take.intro)}</p>
    <dl class="nums">${take.stats.map((s) => `<div><dt>${esc(s.n)}</dt><dd>${inline(s.text)}</dd></div>`).join('')}</dl>
    <p class="take-note">Records, scores and standings from ESPN through ${esc(date)}. Put together with AI help.</p>
  </article>`;
  return `<article class="panel take">
    <div class="section-title"><span>Where it stands</span><span class="count">${kindLabel(take)}</span></div>
    ${onPage ? '' : `<h2>${esc(take.title)}</h2>`}
    <p class="take-by">By <b>${byName(take.author)}</b> · <time datetime="${esc(take.updated)}">${esc(date)}</time></p>
    ${take.body.map(bodyItem).join('\n    ')}
    ${onPage ? sourcesHTML(take) : ''}
    <p class="take-note">${take.kind === 'explainer' ? `Written by ${esc(take.author)}` : `Opinion by ${esc(take.author)}`}, with AI help on research and drafting. Facts link to their sources.</p>
  </article>`;
}
