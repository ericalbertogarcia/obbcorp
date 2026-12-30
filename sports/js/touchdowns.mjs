// TD Scorer Odds page: anytime touchdown chances and fair odds for Giants, Jets and Bills players, plus
// advanced usage metrics and expected touchdowns (xTD). Data: feed.json "touchdowns" (scripts/touchdowns.mjs).

const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = (x, d = 0) => (x == null ? '—' : `${(x * 100).toFixed(d)}%`);
const am = (n) => (n == null ? '—' : n > 0 ? `+${n}` : `${n}`);
const num = (x, d = 1) => (x == null ? '—' : Number(x).toFixed(d));
const signed = (x) => (x == null ? '—' : `${x > 0 ? '+' : ''}${x.toFixed(1)}`);
const when = (iso) => new Date(iso).toLocaleString('en-US', { timeZone: 'America/New_York', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

function oddsTable(team, t) {
  const rows = team.players.filter((p) => p.proj).slice(0, 10);
  if (!rows.length) return '<p class="muted">Odds show up once the next game and its betting line are posted.</p>';
  return `<div class="td-scroll"><table class="td-table td-odds">
    <thead><tr><th scope="col">Player</th><th scope="col">Anytime TD</th><th scope="col">Fair odds</th><th scope="col">2+ TDs</th><th scope="col">xTD per game</th><th scope="col"><span class="sr-only">Calculator</span></th></tr></thead>
    <tbody>${rows.map((p) => `<tr>
      <th scope="row"><span class="td-name">${esc(p.name)}</span><span class="td-pos">${esc(p.pos)}${p.status ? ` · ${esc(p.status)}` : ''}</span></th>
      <td><b class="td-big">${pct(p.proj.any)}</b><span class="td-bar" style="--w:${Math.round(p.proj.any * 100)}%"></span></td>
      <td><b>${am(p.proj.anyOdds)}</b></td>
      <td>${pct(p.proj.two, 1)}</td>
      <td>${num(p.recentXtd, 2)} <span class="td-sub">last 4</span></td>
      <td><a class="td-calc" href="/betting-calculator/?p=${p.proj.any}" aria-label="Check ${esc(p.name)} against your book's price">Check a price</a></td>
    </tr>`).join('')}</tbody></table></div>`;
}

function metricsTable(team) {
  const rows = team.players.slice(0, 14);
  return `<div class="td-scroll"><table class="td-table td-metrics">
    <thead><tr><th scope="col">Player</th><th scope="col" title="Games with a carry or target">G</th><th scope="col">TD</th><th scope="col" title="Expected touchdowns">xTD</th><th scope="col" title="Touchdowns over expected">TDOE</th>
      <th scope="col">Carries</th><th scope="col" title="Share of team carries">Car %</th><th scope="col">Targets</th><th scope="col" title="Share of team targets">Tgt %</th>
      <th scope="col" title="Carries plus targets inside the 20">RZ opps</th><th scope="col" title="Share of team red-zone opportunities">RZ %</th><th scope="col" title="Carries plus targets inside the 10">In 10</th><th scope="col" title="Carries plus targets inside the 5">In 5</th>
      <th scope="col">Yds/car</th><th scope="col" title="Receiving yards per target">Yds/tgt</th><th scope="col">Catch %</th><th scope="col" title="Runs of 10+ and catches of 20+ yards">Explosive</th></tr></thead>
    <tbody>${rows.map((p) => `<tr>
      <th scope="row"><span class="td-name">${esc(p.name)}</span><span class="td-pos">${esc(p.pos)}</span></th>
      <td>${p.g}</td><td><b>${p.td}</b></td><td>${num(p.xtd)}</td><td class="${p.tdoe > 0.5 ? 'td-hot' : p.tdoe < -0.5 ? 'td-cold' : ''}">${signed(p.tdoe)}</td>
      <td>${p.car}</td><td>${pct(p.carShare)}</td><td>${p.tgt}</td><td>${pct(p.tgtShare)}</td>
      <td>${p.rz}</td><td>${pct(p.rzShare)}</td><td>${p.i10}</td><td>${p.i5}</td>
      <td>${num(p.ypc)}</td><td>${num(p.ypt)}</td><td>${pct(p.catchPct)}</td><td>${p.exp}</td>
    </tr>`).join('')}</tbody></table></div>`;
}

export function touchdownsPageHTML(td, teams) {
  if (!td?.teams || !Object.keys(td.teams).length) return '<div class="empty">Touchdown numbers are loading. Check back after the next update.</div>';
  const byKey = Object.fromEntries(teams.map((t) => [t.key, t]));
  const order = ['nyg', 'nyj', 'buf'].filter((k) => td.teams[k]);
  const jump = `<nav class="td-jump" aria-label="Teams">${order.map((k) => `<a href="#td-${k}" style="--c1:${esc(byKey[k]?.colors?.[0] || '#888')}"><span class="sw"></span>${esc(byKey[k]?.name || k)}</a>`).join('')}</nav>`;
  const sections = order.map((k) => {
    const team = td.teams[k], t = byKey[k];
    if (!t) return '';
    const n = team.next;
    const head = n ? `<p class="td-next"><b>Next:</b> ${n.home ? 'vs' : '@'} ${esc(n.opponent)} · ${esc(when(n.date))}${n.implied != null ? ` · Vegas expects <b>${esc(n.implied)}</b> points (season average ${esc(team.avgPts)})` : ''}</p>` : '<p class="td-next">No game scheduled.</p>';
    return `<section class="hm-block panel td-team" id="td-${esc(k)}" style="--c1:${esc(t.colors[0])};--c2:${esc(t.colors[1])}">
      <div class="section-title"><span><span class="sw"></span>${esc(t.full || t.name)}</span><span class="count">${team.games} games</span></div>
      ${head}
      <h3 class="td-h3">Anytime touchdown odds</h3>
      ${oddsTable(team, t)}
      <h3 class="td-h3">Advanced metrics</h3>
      ${metricsTable(team)}
    </section>`;
  }).join('');
  const c = td.curve;
  return `<div class="td">
    <p class="td-lead">Our chance that each Giants, Jets and Bills player scores a touchdown in his next game, and the fair odds for it, built from expected touchdowns (xTD). If your sportsbook pays more than our fair odds, the bet has value by our numbers. If it pays less, it doesn't.</p>
    ${jump}
    ${sections}
    <section class="hm-block panel pj-how"><div class="section-title"><span>How xTD works</span></div>
      <p><b>Every carry and target counts, by distance.</b> We read the play-by-play of ${esc(td.games)} games this season (${esc(td.pool.carries.toLocaleString())} carries and ${esc(td.pool.targets.toLocaleString())} targets) and measured how often each one scores from each spot on the field. A carry from the 1 scored ${pct(c.rush[0][1])} of the time, from the 10 ${pct(c.rush[4][1])}. A target from the 5 scored ${pct(c.target[3][1])} of the time, from the 20 ${pct(c.target[5][1])}.</p>
      <p><b>xTD</b> adds those chances up for every carry and target a player got: how many touchdowns an average player would have scored with the same chances. <b>TDOE</b> (touchdowns over expected) is actual TDs minus xTD. Big positive numbers usually shrink over time, because scoring is mostly about opportunity, not hot streaks.</p>
      <p><b>The odds.</b> We expect TDs in the next game from xTD per game (weighted toward the last four games), with a little weight on actual TDs, then scale for how many points Vegas expects the team to score. The chance of at least one TD comes from a Poisson model. Fair odds have no sportsbook cut, so books will usually offer worse. Players listed as out are left off.</p>
      <p><b>What it can't see.</b> Snap counts, goal-line packages, game plans and injuries that happen after the line is set. Check the injury report before you bet.</p>
    </section>
    <p class="muted pj-fine">For information and entertainment only. Not betting advice, and we don't take bets. You must be 21+ and physically in New York or New Jersey to bet there. Gambling problem? In New York, call 1-877-8-HOPENY or text HOPENY (467369). In New Jersey, call 1-800-GAMBLER. Self-exclusion: <a href="https://gaming.ny.gov/voluntary-self-exclusion" rel="noopener" target="_blank">NYS Gaming Commission</a>.</p>
  </div>`;
}
