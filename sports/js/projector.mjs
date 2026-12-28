// Betting Projector page: our projections for upcoming New York games next to the betting line, the model's
// record, and how it works. Data comes from feed.json "projector" (scripts/projector.mjs). Shared by the app
// and scripts/build-pages.mjs.

const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const signed = (n) => (n == null ? '' : n === 0 ? 'PK' : n > 0 ? `+${n}` : `${n}`);
const pct = (x) => `${Math.round(x * 100)}%`;
const ml = (n) => (n == null ? '—' : n > 0 ? `+${n}` : `${n}`);
const when = (iso) => new Date(iso).toLocaleString('en-US', { timeZone: 'America/New_York', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const rec = ([w, l, p]) => `${w}-${l}${p ? `-${p}` : ''}`;
const winPct = ([w, l]) => (w + l ? `${Math.round((w / (w + l)) * 100)}%` : '—');

function gameCard(u, t) {
  if (!t) return '';
  const at = u.home ? 'vs' : '@';
  const oppShort = u.opponentAbbr;
  const fav = u.proj.margin >= 0 ? t.name : oppShort;
  const spreadRow = u.spread ? `<tr><th scope="row">Spread</th><td>${esc(t.name)} ${esc(signed(u.spread.line))}</td><td>${esc(t.name)} ${esc(signed(-u.proj.margin === 0 ? 0 : Math.round(-u.proj.margin * 2) / 2))}</td>
      <td>${u.spread.lean ? `<span class="pj-lean">${esc(u.spread.lean === 'ny' ? t.name : oppShort)} ${esc(signed(u.spread.lean === 'ny' ? u.spread.line : -u.spread.line))}</span>` : '<span class="pj-none">No edge</span>'}</td></tr>` : '';
  const totalRow = u.total ? `<tr><th scope="row">Total</th><td>${esc(u.total.line)}</td><td>${esc(u.proj.total)}</td>
      <td>${u.total.lean ? `<span class="pj-lean">${u.total.lean === 'over' ? 'Over' : 'Under'} ${esc(u.total.line)}</span>` : '<span class="pj-none">No edge</span>'}</td></tr>` : '';
  const mlRow = u.ml ? `<tr><th scope="row">Win chance</th><td>${esc(pct(u.ml.market))} <span class="pj-sub">(${esc(ml(u.ml.ml))})</span></td><td>${esc(pct(u.proj.win))}</td>
      <td>${u.ml.lean ? `<span class="pj-lean">${esc(u.ml.lean === 'ny' ? t.name : oppShort)} ML</span>` : '<span class="pj-none">No edge</span>'}</td></tr>` : '';
  return `<article class="pj-card panel" style="--c1:${esc(t.colors[0])};--c2:${esc(t.colors[1])}">
    <div class="pj-head"><span class="sw"></span><b>${esc(t.name)}</b> ${at} ${esc(u.opponent)}<span class="pj-when">${esc(when(u.date))}</span></div>
    <div class="pj-score"><div><span>${esc(t.name)}</span><b>${esc(Math.round(u.proj.nyPts))}</b></div><div><span>${esc(oppShort)}</span><b>${esc(Math.round(u.proj.oppPts))}</b></div>
      <p>Projected score. ${esc(fav)} by ${esc(Math.abs(u.proj.margin))}.</p></div>
    ${spreadRow || totalRow || mlRow ? `<table class="pj-table"><thead><tr><th scope="col" style="width: 24%"><br></th><th scope="col" style="width: 26%">Vegas</th><th scope="col" style="width: 22%">Our model</th><th scope="col" style="width: 28%">Lean</th></tr></thead>
      <tbody>${spreadRow}${totalRow}${mlRow}</tbody></table>` : '<p class="pj-none">No betting line posted yet.</p>'}
    <p class="pj-src">${u.provider ? `Line from ${esc(u.provider)}. ` : ''}${u.ml ? `<a href="/betting-calculator/?odds=${encodeURIComponent(u.ml.ml > 0 ? `+${u.ml.ml}` : u.ml.ml)}&p=${u.proj.win}&a=${encodeURIComponent(u.ml.ml > 0 ? `+${u.ml.ml}` : u.ml.ml)}&b=${encodeURIComponent(u.ml.oppMl > 0 ? `+${u.ml.oppMl}` : u.ml.oppMl)}">Run it in the calculator</a>` : ''}</p>
  </article>`;
}

function recordHTML(r, byKey) {
  const total = r.spread[0] + r.spread[1] + r.total[0] + r.total[1] + r.ml[0] + r.ml[1];
  if (!total) return '<p class="muted">The record fills in as New York games with a betting line are played.</p>';
  const picks = r.picks.slice(0, 12).map((p) => {
    const t = byKey[p.team];
    const parts = [
      p.spread && `${p.spread.lean === 'ny' ? t?.name : p.opponentAbbr} ${signed(p.spread.lean === 'ny' ? p.spread.line : -p.spread.line)} <b class="pj-${p.spread.result}">${p.spread.result}</b>`,
      p.total && `${p.total.lean === 'over' ? 'Over' : 'Under'} ${p.total.line} <b class="pj-${p.total.result}">${p.total.result}</b>`,
      p.ml && `${p.ml.lean === 'ny' ? t?.name : p.opponentAbbr} ML <b class="pj-${p.ml.result}">${p.ml.result}</b>`,
    ].filter(Boolean).join(' · ');
    return `<li><span class="pj-date">${esc(new Date(p.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/New_York' }))}</span>
      <span>${esc(t?.name || '')} ${p.home ? 'vs' : '@'} ${esc(p.opponentAbbr)}, ${esc(p.score)}</span><span class="pj-picks">${parts}</span></li>`;
  }).join('');
  return `<div class="pj-rec"><div><b>${rec(r.spread)}</b><span>Against the spread · ${winPct(r.spread)}</span></div>
    <div><b>${rec(r.total)}</b><span>Totals · ${winPct(r.total)}</span></div>
    <div><b>${rec(r.ml)}</b><span>Moneyline · ${winPct(r.ml)}</span></div></div>
    <p class="muted pj-fine">Every past New York game this season with a line, projected using only games played before it, then graded. Only leans count. You need to win about 52.4% at standard -110 odds just to break even.</p>
    ${picks ? `<ul class="pj-picklist">${picks}</ul>` : ''}`;
}

export function projectorPageHTML(proj, teams, futuresHTML = '') {
  const byKey = Object.fromEntries(teams.map((t) => [t.key, t]));
  const up = proj?.upcoming || [];
  return `<div class="pj">
    <section class="hm-block"><div class="section-title"><span>This week's New York games</span>${proj?.updatedAt ? `<span class="count">Updated ${esc(when(proj.updatedAt))}</span>` : ''}</div>
      ${up.length ? `<div class="pj-grid">${up.map((u) => gameCard(u, byKey[u.team])).join('')}</div>` : '<div class="empty">No New York games with a projection this week. NFL, NBA and NHL games show up here once the season has enough games to rate teams.</div>'}
    </section>
    <section class="hm-block panel"><div class="section-title"><span>How the model has done</span></div>${proj?.record ? recordHTML(proj.record, byKey) : '<p class="muted">Loading.</p>'}</section>
    <section class="hm-block panel pj-how"><div class="section-title"><span>How it works</span></div>
      <p>We rate every NFL, NBA and NHL team from this season's scores, adjusting for opponent and home field, and pull small samples toward average so one blowout doesn't swing a rating. From those ratings we project each New York game's score, spread, total and win chance, then compare them with the betting line. When the gap is big enough to matter, we show a lean. Most weeks, most games show no edge, and that's the honest answer.</p>
      <p>It's a simple model, it doesn't know about injuries or rest, and it will be wrong a lot. Use it as one opinion, not a sure thing.</p>
    </section>
    <p class="pj-calc-link"><a href="/betting-calculator/">Betting Calculator</a>: convert odds, remove the vig, price a parlay and size a bet.</p>
    ${futuresHTML ? `<h2 class="pj-h2">Season futures</h2>${futuresHTML}` : ''}
    <p class="muted pj-fine">For information and entertainment only. We don't take bets. 21+. Gambling problem? Call 1-877-8-HOPENY or text HOPENY (467369).</p>
  </div>`;
}
