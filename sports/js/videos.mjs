// Latest YouTube videos for New York teams (feed.json "videos", built by scripts/update-sports.mjs).
// Each card shows the thumbnail only; clicking it swaps in YouTube's own player (privacy-enhanced mode),
// so pages stay fast and every view counts for the creator. Shared by the app and scripts/build-pages.mjs.

const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const okId = (id) => /^[\w-]{11}$/.test(id || '');
const ago = (iso) => {
  const h = (Date.now() - Date.parse(iso)) / 36e5;
  if (h < 1) return 'just now';
  if (h < 24) return `${Math.round(h)}h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? 'yesterday' : `${d} days ago`;
};

export function videosFor(videos, teamKey = '') {
  return (videos?.items || []).filter((v) => okId(v.id) && (!teamKey || v.team === teamKey));
}

// Home and the videos page show one video per team before a second from any team.
export function mixTeams(items) {
  const byTeam = {};
  for (const v of items) (byTeam[v.team] ||= []).push(v);
  const out = [];
  for (let round = 0; out.length < items.length; round++) {
    const batch = Object.values(byTeam).map((l) => l[round]).filter(Boolean);
    if (!batch.length) break;
    out.push(...batch.sort((a, b) => b.published.localeCompare(a.published)));
  }
  return out;
}

export function videoGridHTML(items, teamsByKey, { limit = 8, showTeam = true } = {}) {
  if (!items.length) return '<div class="empty">No new videos this week. Check back soon.</div>';
  const seen = new Set();
  return `<div class="vids">${items.filter((v) => !seen.has(v.id) && seen.add(v.id)).slice(0, limit).map((v) => {
    const t = teamsByKey[v.team];
    return `<figure class="vid"${t ? ` style="--c1:${esc(t.colors[0])};--c2:${esc(t.colors[1])}"` : ''}>
      <button class="vid-play" type="button" data-yt="${esc(v.id)}" aria-label="Play video: ${esc(v.title)}">
        <img src="https://i.ytimg.com/vi/${esc(v.id)}/mqdefault.jpg" alt="" loading="lazy" width="320" height="180">
        <span class="vid-btn" aria-hidden="true"><svg viewBox="0 0 24 24" width="22" height="22"><path d="M8 5v14l11-7z" fill="currentColor"/></svg></span>
      </button>
      <figcaption><div class="vid-title">${esc(v.title)}</div>
        <div class="vid-meta">${showTeam && t ? `<span class="sw"></span>${esc(t.name)} · ` : ''}${esc(v.channel)} · ${esc(ago(v.published))} · <a href="https://www.youtube.com/watch?v=${esc(v.id)}" target="_blank" rel="noopener">YouTube</a></div>
      </figcaption>
    </figure>`;
  }).join('')}</div>`;
}

export function videosPageHTML(videos, teams) {
  const byKey = Object.fromEntries(teams.map((t) => [t.key, t]));
  const all = videosFor(videos);
  const sections = teams.map((t) => {
    const list = videosFor(videos, t.key);
    return list.length ? `<section class="hm-block" id="${esc(t.key)}"><div class="section-title"><span>${esc(t.full)}</span><span class="count">${list.length} videos</span></div>${videoGridHTML(list, byKey, { limit: 8, showTeam: false })}</section>` : '';
  }).join('');
  return `<div class="vids-page">
    ${all.length ? `<section class="hm-block"><div class="section-title"><span>Newest</span></div>${videoGridHTML(mixTeams(all), byKey, { limit: 8 })}</section>${sections}` : '<div class="empty">Videos are loading. Check back after the next update.</div>'}
    <p class="muted pj-fine">Videos play from each channel's YouTube page, and every view counts for the creator. Creators who'd rather not be featured can email hellonysportsbar@gmail.com.</p>
  </div>`;
}

// Swap a thumbnail for the player. Called from the app's click handler.
export function playVideo(btn) {
  const id = btn.dataset.yt;
  if (!okId(id)) return;
  const f = document.createElement('iframe');
  f.src = `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0&playsinline=1`;
  f.title = btn.getAttribute('aria-label') || 'YouTube video';
  f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
  f.allowFullscreen = true;
  f.className = 'vid-frame';
  btn.replaceWith(f);
}
