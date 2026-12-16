// Signed opinion pieces and unsigned "by the numbers" pieces (kind: "numbers"), one per team, shown at the top of that team's rumors page. Text lives in
// sports/data/takes.json. Shared by the app and scripts/build-pages.mjs so both draw the same thing.

const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Supports [text](https://link), **bold** and "## Subheading"; everything else is plain text.
const inline = (s) => esc(s)
  .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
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

export function takeHTML(take) {
  if (!take) return '';
  const date = longDate(take.updated);
  if (take.kind === 'numbers') return `<article class="panel take">
    <div class="section-title"><span>By the numbers</span></div>
    <h2>${esc(take.title)}</h2>
    <p class="take-by">${esc(take.author)} · <time datetime="${esc(take.updated)}">${esc(date)}</time></p>
    <p>${inline(take.intro)}</p>
    <dl class="nums">${take.stats.map((s) => `<div><dt>${esc(s.n)}</dt><dd>${inline(s.text)}</dd></div>`).join('')}</dl>
    <p class="take-note">Records, scores and standings from ESPN through ${esc(date)}. Put together with AI help.</p>
  </article>`;
  return `<article class="panel take">
    <div class="section-title"><span>Where it stands</span><span class="count">Opinion</span></div>
    <h2>${esc(take.title)}</h2>
    <p class="take-by">By <b>${esc(take.author)}</b> · <time datetime="${esc(take.updated)}">${esc(date)}</time></p>
    ${take.body.map((p) => (p.startsWith('## ') ? `<h3>${esc(p.slice(3))}</h3>` : `<p>${inline(p)}</p>`)).join('\n    ')}
    <p class="take-note">Opinion by ${esc(take.author)}, with AI help on research and drafting. Facts link to their sources.</p>
  </article>`;
}
