// The desktop menu row, shared by the browser app and the prerender, so every page ships with its menu links
// already in the HTML (search engines and no-JS visitors can follow them; the app only opens and closes panels).
//
// Layout (desktop, like ESPN): All NY · NFL ▾ · MLB ▾ · NBA ▾ · WNBA ▾ · NHL ▾ · College Basketball ▾ |
// Videos · Podcasts · Betting Projector · Betting Calculator · More ▾. Each league panel lists its teams with
// quick links that match the team-page tabs (Results, News, Trade Rumors, Injuries, Bars, Roster). Bars shows only for teams with confirmed bars.
import { teamPath, SECTIONS } from './seo.mjs';
import { barsFor } from './bars.mjs';
import { TAKES_PATH } from './takes.mjs';
import { COLLEGE_PATH, collegePath } from './college.mjs';

const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const LEAGUE_ORDER = ['NFL', 'MLB', 'NBA', 'WNBA', 'NHL'];
// Same names and order as the tabs on each team page.
const QUICK = [['results', 'Results'], ['news', 'News'], ['articles', 'Articles'], ['rumors', 'Trade Rumors'], ['injuries', 'Injuries'], ['bars', 'Bars'], ['roster', 'Roster']];
const chev = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
const cur = (on) => (on ? ' aria-current="page"' : '');
const colors = (t) => (t?.colors ? `--c1:${t.colors[0]};--c2:${t.colors[1]}` : '--c1:#8a8a8a;--c2:#8a8a8a');

// One drop-down: the button plus its panel, side by side in the HTML.
function dropdown(id, label, active, panelClass, panel) {
  return `<div class="dd-item"><button class="chip sec nav-dd lg-dd ${active ? 'active' : ''}" type="button" id="${id}" data-pop="${id}-pop" aria-haspopup="true" aria-expanded="false" aria-controls="${id}-pop">${label}${chev}</button>
    <div class="nav-pop ${panelClass}" id="${id}-pop" hidden>${panel}</div></div>`;
}

// { teams, collegeTeams, key, tab, section, collegeSlug, isLive } → { lead, side }
export function navHTML({ teams = [], collegeTeams = [], key = '', tab = 'news', section = '', collegeSlug = null, isLive = () => false, bars = null }) {
  const byKey = Object.fromEntries(teams.map((t) => [t.key, t]));
  const curLeague = key ? byKey[key]?.league : section === 'college' ? 'College' : '';
  const leagues = LEAGUE_ORDER.filter((lg) => teams.some((t) => t.league === lg));
  const hubLinks = `<div class="np-hubs"><a href="${SECTIONS.rumorsHub.path}">All New York trade rumors</a><a href="${SECTIONS.newsHub.path}">All New York sports news</a></div>`;

  const leaguePanel = (lg) => `<div class="np-league">${lg}</div>` + teams.filter((t) => t.league === lg).map((t) => `<div class="np-team" style="${colors(t)}">
      <a class="np-team-name ${key === t.key ? 'active' : ''}" href="${teamPath(t)}"><span class="sw"></span>${esc(t.full || t.name)}${isLive(t.key) ? '<span class="live-pip" title="Live"></span>' : ''}</a>
      <div class="np-team-links">${QUICK.filter(([tb]) => tb !== 'bars' || barsFor(bars, t.key).length).map(([tb, label]) => `<a href="${teamPath(t, tb)}"${cur(key === t.key && tab === tb)}>${label}<span class="sr-only">: ${esc(t.full || t.name)}</span></a>`).join('')}</div></div>`).join('') + hubLinks;

  const big = collegeTeams.filter((t) => t.tier === 1);
  const mid = collegeTeams.filter((t) => t.tier === 2);
  const collegePanel = `<div class="np-league">COLLEGE BASKETBALL · NY, NJ &amp; CT</div>`
    + big.map((t) => `<div class="np-team" style="--c1:#8a8a8a;--c2:#8a8a8a"><a class="np-team-name ${collegeSlug === t.slug ? 'active' : ''}" href="${collegePath(t)}"${cur(collegeSlug === t.slug)}><span class="sw"></span>${esc(t.name)}<span class="sr-only"> basketball</span></a></div>`).join('')
    + (mid.length ? `<div class="np-more"><span>More:</span> ${mid.map((t) => `<a href="${collegePath(t)}">${esc(t.short)}<span class="sr-only"> basketball</span></a>`).join(' · ')}</div>` : '')
    + `<a class="np-all" href="${COLLEGE_PATH}"${cur(section === 'college' && !collegeSlug)}>All 37 tri-state teams, scores and rankings</a>`;

  const lead = [
    `<a class="chip lg-chip ${key || section ? '' : 'active'}" data-key="all" href="/"${cur(!key && !section)}>All NY</a>`,
    ...leagues.map((lg) => dropdown(`nav-lg-${lg.toLowerCase()}`, lg, curLeague === lg, 'nav-pop-league', leaguePanel(lg))),
    collegeTeams.length ? dropdown('nav-lg-college', '<span class="nav-label">College<span class="nav-long"> Basketball</span></span>', curLeague === 'College', 'nav-pop-league', collegePanel) : '',
  ].join('');

  const more = [['touchdowns', SECTIONS.touchdowns], ['takes', { path: TAKES_PATH, label: 'Articles' }], ['rumorsHub', SECTIONS.rumorsHub], ['newsHub', SECTIONS.newsHub]];
  const moreActive = more.some(([k]) => k === section);
  const morePanel = more.map(([k, s]) => `<a class="${section === k ? 'active' : ''} ${k === 'touchdowns' ? 'bet' : ''}" href="${s.path}"${cur(section === k)}>${esc(s.label)}</a>`).join('');
  // "Betting" hides on mid-size laptops so the row stays on one line; it stays in the HTML and the link text.
  const tool = (k) => `<a class="chip sec bet ${section === k ? 'active' : ''}" href="${SECTIONS[k].path}"${cur(section === k)}><span class="nav-label"><span class="nav-long nav-long-b">Betting </span>${esc(SECTIONS[k].label.replace(/^Betting /, ''))}</span></a>`;
  const side = [
    ...['videos', 'podcasts'].map((k) => `<a class="chip sec ${section === k ? 'active' : ''}" href="${SECTIONS[k].path}"${cur(section === k)}>${esc(SECTIONS[k].label)}</a>`),
    tool('projector'),
    tool('calculator'),
    `<div class="dd-item"><button class="chip sec nav-dd ${moreActive ? 'active' : ''}" type="button" id="nav-more" data-pop="nav-more-pop" aria-haspopup="true" aria-expanded="false" aria-controls="nav-more-pop">More${chev}</button><div class="nav-pop" id="nav-more-pop" hidden>${morePanel}</div></div>`,
  ].join('');
  return { lead, side };
}
