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
  const evTag = (ev) => (ev != null ? `<span class="pj-ev">${ev >= 0 ? '+' : ''}${(ev * 100).toFixed(1)}% EV</span>` : '');
  const mlSide = u.ml && u.ml.edge < 0 ? { odds: u.ml.oppMl, p: 1 - u.proj.win } : u.ml ? { odds: u.ml.ml, p: u.proj.win } : null;
  const am = (n) => (n > 0 ? `+${n}` : `${n}`);
  const spreadRow = u.spread ? `<tr><th scope="row">Spread</th><td>${esc(t.name)} ${esc(signed(u.spread.line))}</td><td>${esc(t.name)} ${esc(signed(-u.proj.margin === 0 ? 0 : Math.round(-u.proj.margin * 2) / 2))}</td>
      <td>${u.spread.lean ? `<span class="pj-lean">${esc(u.spread.lean === 'ny' ? t.name : oppShort)} ${esc(signed(u.spread.lean === 'ny' ? u.spread.line : -u.spread.line))}</span>` : '<span class="pj-none">No edge</span>'}${u.spread.cover != null ? `<span class="pj-sub2">${esc(t.name)} cover ${esc(pct(u.spread.cover))}${u.spread.push > 0.005 ? `, push ${esc(pct(u.spread.push))}` : ''}</span>` : ''}${u.spread.lean ? evTag(u.spread.ev) : ''}</td></tr>` : '';
  const totalRow = u.total ? `<tr><th scope="row">Total</th><td>${esc(u.total.line)}</td><td>${esc(u.proj.total)}</td>
      <td>${u.total.lean ? `<span class="pj-lean">${u.total.lean === 'over' ? 'Over' : 'Under'} ${esc(u.total.line)}</span>` : '<span class="pj-none">No edge</span>'}${u.total.over != null ? `<span class="pj-sub2">Over ${esc(pct(u.total.over))}</span>` : ''}</td></tr>` : '';
  const mlRow = u.ml ? `<tr><th scope="row">Win chance</th><td>${esc(pct(u.ml.market))} <span class="pj-sub">(${esc(ml(u.ml.ml))})</span></td><td>${esc(pct(u.proj.win))}</td>
      <td>${u.ml.lean ? `<span class="pj-lean">${esc(u.ml.lean === 'ny' ? t.name : oppShort)} ML</span>` : '<span class="pj-none">No edge</span>'}${u.ml.lean ? evTag(u.ml.ev) : ''}</td></tr>` : '';
  return `<article class="pj-card panel" style="--c1:${esc(t.colors[0])};--c2:${esc(t.colors[1])}">
    <div class="pj-head"><span class="sw"></span><b>${esc(t.name)}</b> ${at} ${esc(u.opponent)}<span class="pj-when">${esc(when(u.date))}</span></div>
    <div class="pj-score"><div><span>${esc(t.name)}</span><b>${esc(Math.round(u.proj.nyPts))}</b></div><div><span>${esc(oppShort)}</span><b>${esc(Math.round(u.proj.oppPts))}</b></div>
      <p>Projected score. ${esc(fav)} by ${esc(Math.abs(u.proj.margin).toFixed(1))}.${u.proj.model ? ` Our ratings alone say ${esc((u.proj.model.margin >= 0 ? t.name : oppShort))} by ${esc(Math.abs(u.proj.model.margin).toFixed(1))}; the number above blends that with the market (${esc(Math.round((u.proj.marketWeight || 0.7) * 100))}% market).` : ''}</p></div>
    ${spreadRow || totalRow || mlRow ? `<table class="pj-table"><thead><tr><th scope="col" style="width: 24%"><br></th><th scope="col" style="width: 26%">Vegas</th><th scope="col" style="width: 22%">Our number</th><th scope="col" style="width: 28%">Lean</th></tr></thead>
      <tbody>${spreadRow}${totalRow}${mlRow}</tbody></table>` : '<p class="pj-none">No betting line posted yet.</p>'}
    <p class="pj-src">${u.provider ? `Line from ${esc(u.provider)}. ` : ''}${mlSide ? `<a href="/betting-calculator/?odds=${encodeURIComponent(am(mlSide.odds))}&p=${mlSide.p.toFixed(3)}&a=${encodeURIComponent(am(u.ml.ml))}&b=${encodeURIComponent(am(u.ml.oppMl))}">Run it in the calculator</a>` : ''}</p>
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
  const u = (k) => (r.units ? ` · ${r.units[k] >= 0 ? '+' : ''}${r.units[k].toFixed(1)} units` : '');
  return `<div class="pj-rec"><div><b>${rec(r.spread)}</b><span>Against the spread · ${winPct(r.spread)}${u('spread')}</span></div>
    <div><b>${rec(r.total)}</b><span>Totals · ${winPct(r.total)}${u('total')}</span></div>
    <div><b>${rec(r.ml)}</b><span>Moneyline · ${winPct(r.ml)}${u('ml')}</span></div></div>
    <p class="muted pj-fine">Every past New York game this season with a line, projected using only games played before it, then graded. Only leans count. Units are profit per 1 unit risked, at -110 for spreads and totals and at the real price for moneylines, where an underdog can lose more often than it wins and still make money. You need to win about 52.4% at standard -110 odds just to break even, and it takes hundreds of bets to tell skill from luck: over 100 bets, a coin flip lands anywhere from 40% to 60%.</p>
    ${picks ? `<ul class="pj-picklist">${picks}</ul>` : ''}`;
}

// Plain-language glossary shown on the projector page.
export const GLOSSARY = [
  ['Point spread', 'How many points the favorite has to win by. The favorite is listed with a minus (-3), the underdog with a plus (+3).'],
  ['Cover', 'Beat the spread. A -3 favorite that wins by 4 covers; one that wins by 2 does not.'],
  ['Push', 'The result lands exactly on the number, so the bet is refunded.'],
  ['Moneyline', 'A bet on who wins outright. -150 means bet $150 to win $100; +130 means bet $100 to win $130.'],
  ['Total (over/under)', 'A bet on whether both teams combined score more or less than a number.'],
  ['Vig (juice)', "The book's cut, built into the price. At -110 on both sides you risk $110 to win $100."],
  ['Hold', 'The share of all money bet that the book expects to keep. A -110/-110 market holds about 4.5%.'],
  ['Implied probability', 'The win chance a price implies. -110 implies 52.4%, which is also the break-even rate.'],
  ['No-vig (fair) odds', 'The price with the vig taken out, which shows what the market really thinks.'],
  ['Expected value (EV)', 'What a bet earns on average over many tries. +3% EV means about $3 per $100 in the long run.'],
  ['Edge', 'The gap between your win chance and the market\'s fair chance.'],
  ['ATS', 'Against the spread: a record of covers, not wins.'],
  ['Key numbers', 'Margins that happen a lot in the NFL (3, 7, 6, 10, 14), so lines on either side of them matter more.'],
  ['Hook', 'The half point in a line like -3.5. It means the bet can\'t push.'],
  ['Buying points', 'Paying a worse price to move the spread in your favor.'],
  ['Parlay', 'Several bets joined into one. Every leg has to win, and the payout multiplies, but so does the book\'s cut.'],
  ['Teaser', 'A parlay where you move every line in your favor in return for a smaller payout.'],
  ['Puck line', 'The NHL spread, nearly always 1.5 goals.'],
  ['Run line', 'The MLB spread, nearly always 1.5 runs.'],
  ['Futures', 'A bet on something settled later, like the champion or a win total.'],
  ['Prop', 'A bet on a player or event inside a game, like touchdowns or strikeouts.'],
  ['Chalk', 'The favorite.'],
  ['Underdog (dog)', 'The team expected to lose.'],
  ["Pick'em", 'No favorite: the spread is zero.'],
  ['Closing line', 'The final line before the game. Beating it regularly is the best sign a bettor or model is good.'],
  ['Closing line value (CLV)', 'How much better your price was than the closing line.'],
  ['Steam', 'A sudden line move across many books, usually from sharp money.'],
  ['Sharp', 'A skilled, winning bettor. Square means a casual one.'],
  ['Hedge', 'Betting the other side to lock in profit or cut risk.'],
  ['Middle', 'Bets on both sides at different numbers, so a result in between wins both.'],
  ['Unit', 'Your standard bet size, often 1% of your bankroll.'],
  ['Bankroll', 'Money set aside only for betting.'],
  ['Kelly criterion', 'A formula for bet size based on your edge. Most people bet a quarter of it or less.'],
  ['Variance', 'The natural swings around what you\'d expect. Good bets lose often.'],
  ['Power rating', 'A number for how good a team is, in points against an average team.'],
  ['Home-field advantage', 'What playing at home is worth: about 1.5 points in the NFL today, 2 in the NBA.'],
  ['Backdoor cover', 'A late, meaningless score that flips who covered.'],
  ['Favorite-longshot bias', 'Long shots tend to be overpriced compared with their real chance of winning.'],
  ['Regulation line', 'An NHL bet graded on the first 60 minutes only, where a tie is its own result.'],
];

export function projectorPageHTML(proj, teams, futuresHTML = '') {
  const byKey = Object.fromEntries(teams.map((t) => [t.key, t]));
  const up = proj?.upcoming || [];
  return `<div class="pj">
    <section class="hm-block"><div class="section-title"><span>This week's New York games</span>${proj?.updatedAt ? `<span class="count">Updated ${esc(when(proj.updatedAt))}</span>` : ''}</div>
      ${up.length ? `<div class="pj-grid">${up.map((u) => gameCard(u, byKey[u.team])).join('')}</div>` : '<div class="empty">No New York games with a projection this week. NFL, NBA and NHL games show up here once the season has enough games to rate teams.</div>'}
    </section>
    <section class="hm-block panel"><div class="section-title"><span>How the model has done</span></div>${proj?.record ? recordHTML(proj.record, byKey) : '<p class="muted">Loading.</p>'}</section>
    <section class="hm-block panel pj-how"><div class="section-title"><span>How it works</span></div>
      <p><b>Ratings.</b> We rate every NFL, NBA and NHL team from this season's scores, adjusting for opponent and home field. Home field is set at what it's worth today: about 1.5 points in the NFL, 2 in the NBA and a tenth of a goal in the NHL. Every team starts the season as average, and its rating moves away from average only as games pile up.</p>
      <p><b>Respect the market.</b> Betting lines are set by very sharp markets, so our number is mostly the market's, nudged by our ratings: 65% market in the NFL, 70% in the NBA and NHL, 80% early in a season. When our ratings still move the number enough to matter, that's a lean.</p>
      <p><b>Real probabilities.</b> Football margins bunch up on key numbers: about 15% of NFL games end in a 3-point margin and 9% in 7, so a half point around those numbers is worth far more than one around 11. Our cover and push chances account for that. Hockey uses a goal-by-goal model with overtime included, since about one game in five goes past regulation. Vegas's cut (the vig) is taken out before we compare chances.</p>
      <p><b>Leans need value.</b> We only flag a bet when it shows positive expected value after the vig: at least 2.5% on NFL spreads, at least a 3-point edge and 3% value on moneylines (4 points on big underdogs), and a clear gap on totals. Most weeks most games show no edge, and that's the honest answer. The model doesn't know about injuries or rest, so check the news before you trust a lean.</p>
    </section>
    <section class="hm-block panel pj-gloss"><div class="section-title"><span>Betting terms</span></div>
      <dl>${GLOSSARY.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
    </section>
    <p class="pj-calc-link"><a href="/touchdown-odds/">TD Scorer Odds</a>: anytime touchdown chances and xTD for every Giants, Jets and Bills player.</p>
    <p class="pj-calc-link"><a href="/betting-calculator/">Betting Calculator</a>: convert odds, remove the vig, price a parlay and size a bet.</p>
    ${futuresHTML ? `<h2 class="pj-h2">Season futures</h2>${futuresHTML}` : ''}
    <p class="muted pj-fine">For information and entertainment only. Not betting advice, and we don't take bets. You must be 21+ and physically in New York or New Jersey to bet there. Gambling problem? In New York, call 1-877-8-HOPENY or text HOPENY (467369). In New Jersey, call 1-800-GAMBLER. Self-exclusion: <a href="https://gaming.ny.gov/voluntary-self-exclusion" rel="noopener" target="_blank">NYS Gaming Commission</a>.</p>
  </div>`;
}
