// Signed opinion pieces, one per team, shown at the top of that team's rumors page. Text lives in
// sports/data/takes.json. Shared by the app and scripts/build-pages.mjs so both draw the same thing.

const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Supports [text](https://link), **bold** and "## Subheading"; everything else is plain text.
const inline = (s) => esc(s)
  .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
  .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');

export function takeHTML(take) {
  if (!take) return '';
  const date = new Date(`${take.updated}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  return `<article class="panel take">
    <div class="section-title"><span>Where it stands</span><span class="count">Opinion</span></div>
    <h2>${esc(take.title)}</h2>
    <p class="take-by">By <b>${esc(take.author)}</b> · <time datetime="${esc(take.updated)}">${esc(date)}</time></p>
    ${take.body.map((p) => (p.startsWith('## ') ? `<h3>${esc(p.slice(3))}</h3>` : `<p>${inline(p)}</p>`)).join('\n    ')}
    <p class="take-note">Opinion by ${esc(take.author)}, with AI help on research and drafting. Facts link to their sources.</p>
  </article>`;
}
