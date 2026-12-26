// Latest episodes from New York team podcasts (feed.json "podcasts", built by scripts/update-sports.mjs).
// Episodes play right on the page from the show's own public feed; every row names the show and links to it.
// Shared by the app and scripts/build-pages.mjs.

const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = (u) => (/^https:\/\//i.test(u || '') ? esc(u) : '');


const ago = (iso) => {
  const h = (Date.now() - Date.parse(iso)) / 36e5;
  if (h < 1) return 'just now';
  if (h < 24) return `${Math.round(h)}h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? 'yesterday' : d < 7 ? `${d} days ago` : new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/New_York' });
};
const len = (s) => (!s ? '' : s >= 3600 ? `${Math.floor(s / 3600)} hr ${Math.round((s % 3600) / 60)} min` : `${Math.max(1, Math.round(s / 60))} min`);

export function episodesFor(podcasts, teamKey = '') {
  return (podcasts?.episodes || []).filter((e) => !teamKey || e.team === teamKey);
}

// One episode row: art, show, title, length, a Play button that swaps in an audio player, and a link to the show.
export function episodeListHTML(eps, teamsByKey, { limit = 8, showTeam = true } = {}) {
  if (!eps.length) return '<div class="empty">No new episodes this week. Check back soon.</div>';
  return `<ul class="pods">${eps.slice(0, limit).map((e) => {
    const t = teamsByKey[e.team];
    const audio = safeUrl(e.audio);
    const link = safeUrl(e.link) || safeUrl(e.showUrl);
    return `<li class="pod"${t ? ` style="--c1:${esc(t.colors[0])};--c2:${esc(t.colors[1])}"` : ''}>
      ${safeUrl(e.image) ? `<img class="pod-art" src="${safeUrl(e.image)}" alt="" loading="lazy" width="56" height="56">` : '<span class="pod-art"></span>'}
      <div class="pod-body">
        <div class="pod-show">${showTeam && t ? `<span class="sw"></span>${esc(t.name)} · ` : ''}${esc(e.show)}</div>
        <div class="pod-title">${esc(e.title)}</div>
        <div class="pod-meta">${esc(ago(e.published))}${e.seconds ? ` · ${esc(len(e.seconds))}` : ''}${link ? ` · <a href="${link}" target="_blank" rel="noopener">Show page</a>` : ''}</div>
        ${audio ? `<button class="pod-play" type="button" data-audio="${audio}" aria-label="Play ${esc(e.title)}"><svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M7 4.5v15l13-7.5z" fill="currentColor"/></svg>Play</button>` : ''}
      </div>
    </li>`;
  }).join('')}</ul>`;
}

export function podcastsPageHTML(podcasts, teams) {
  const byKey = Object.fromEntries(teams.map((t) => [t.key, t]));
  const all = episodesFor(podcasts);
  const withEps = teams.filter((t) => all.some((e) => e.team === t.key));
  return `<div class="layout"><section class="panel"><div class="section-title"><span>Newest episodes</span></div>${episodeListHTML(all, byKey, { limit: 12 })}</section>
    <aside class="stack">${withEps.map((t) => `<section class="panel" id="pods-${esc(t.key)}"><div class="section-title"><span>${esc(t.name)} podcasts</span></div>${episodeListHTML(episodesFor(podcasts, t.key), byKey, { limit: 4, showTeam: false })}</section>`).join('')}</aside></div>
    <p class="muted pod-note">Episodes come from each show's public podcast feed and belong to their creators. Subscribe to the ones you like in your podcast app.</p>
    <p class="muted pod-note"><b>Podcasters:</b> want your show added or removed? Email <a href="mailto:hellonysportsbar@gmail.com?subject=Podcast%20listing">hellonysportsbar@gmail.com</a>.</p>`;
}
