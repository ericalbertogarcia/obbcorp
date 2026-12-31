// "Bars" tab: where each team's fans watch the game. Shared by the app and scripts/build-pages.mjs.
// Data lives in sports/data/bars.json. Every bar carries the source for its team link and the list has a checked date.
// Labels are editorial and are never for sale; a paid spot must be marked "Sponsored".

import { teamPath, nickname } from './seo.mjs';

const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = (u) => (/^https?:\/\//i.test(u || '') ? esc(u) : '#');
const TZ = 'America/New_York';
const EMAIL = 'hellonysportsbar@gmail.com';

const LABELS = { official: 'Official team bar', fanclub: 'Fan club bar', favorite: 'Fan favorite' };
const ORDER = Object.keys(LABELS);
// Below this many bars the page works for visitors but isn't offered to search engines.
export const MIN_INDEXED_BARS = 3;

export const barsFor = (data, key) => (data?.teams?.[key] || []).slice().sort((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type));
const longDate = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: TZ, month: 'long', day: 'numeric', year: 'numeric' });
const mapUrl = (b) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${b.name}, ${b.address}`)}`;
const suggest = (t) => `mailto:${EMAIL}?subject=${encodeURIComponent(`${t.name} bar suggestion`)}`;

function nextGame(info) {
  const g = info?.nextGame;
  if (!g || g.state === 'post' || Date.parse(g.date) < Date.now() - 4 * 36e5) return '';
  const when = new Date(g.date).toLocaleString('en-US', { timeZone: TZ, weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  return `${g.home ? 'vs' : 'at'} ${nickname(g.opponent)}, ${when} ET${g.broadcast ? ` on ${g.broadcast}` : ''}`;
}

const barItem = (b) => `<li><div class="bar-top"><b>${b.url ? `<a href="${safeUrl(b.url)}" target="_blank" rel="noopener">${esc(b.name)}</a>` : esc(b.name)}</b><span class="bar-tag bar-${esc(b.type)}">${esc(LABELS[b.type] || '')}</span></div>
  <div class="bar-area">${esc(b.area)}</div>
  ${b.note ? `<p>${esc(b.note)}</p>` : ''}
  <div class="bar-links"><a href="${esc(mapUrl(b))}" target="_blank" rel="noopener">${esc(b.address)}</a><span>Source: <a href="${safeUrl(b.source)}" target="_blank" rel="noopener">${esc(b.sourceName || 'link')}</a></span></div></li>`;

export function barsHTML(data, t, info) {
  const list = barsFor(data, t.key);
  if (!list.length) return `<section class="panel bars"><h2>Bars to watch ${esc(t.name)} games</h2><p>We haven't confirmed any ${esc(t.name)} bars yet. Know one? <a href="${suggest(t)}">Tell us about it</a>.</p></section>`;
  const next = nextGame(info);
  const official = list.find((b) => b.type === 'official');
  return `<section class="panel bars"><h2>Bars to watch ${esc(t.name)} games</h2>
    ${next ? `<p class="bars-next"><b>Next game:</b> ${esc(next)}</p>` : ''}
    <ul class="bar-list">${list.map(barItem).join('')}</ul>
    ${official ? `<p>Not near you? <a class="bars-all" href="${safeUrl(official.source)}" target="_blank" rel="noopener">See the full list from the ${esc(official.sourceName)}</a>.</p>` : ''}
    <p class="hub-meta">Checked ${esc(longDate(data.checked))}. Bars can change plans, so call ahead to make sure the game is on. Official: listed by the team. Fan club: an organized fan group meets there. Fan favorite: known for ${esc(t.name)} fans. 21+ to drink.</p>
    <p class="hub-meta">Know a ${esc(t.name)} bar we missed, or see something out of date? <a href="${suggest(t)}">Send it to us</a>.</p>
  </section>`;
}

// Short version for the injuries page in the days before a game.
export function barsTeaserHTML(data, t) {
  const list = barsFor(data, t.key).slice(0, 3);
  if (!list.length) return '';
  return `<section class="panel bars bars-mini"><h2>Where to watch with ${esc(t.name)} fans</h2>
    <ul>${list.map((b) => `<li><b>${esc(b.name)}</b> <span class="bar-area">${esc(b.area)}</span></li>`).join('')}</ul>
    <a class="bars-all" href="${teamPath(t, 'bars')}">See all ${esc(t.name)} bars</a></section>`;
}
