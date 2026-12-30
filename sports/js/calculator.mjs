// Betting calculator: odds conversion, payout, no-vig fair odds, parlays, expected value and Kelly stake.
// The math is plain functions (exported for tests); the page is static HTML that initCalculator() brings to life.

// ── math ──
export const americanToDecimal = (a) => (a > 0 ? 1 + a / 100 : 1 + 100 / -a);
export const decimalToAmerican = (d) => (d >= 2 ? (d - 1) * 100 : -100 / (d - 1));
export const impliedProb = (d) => 1 / d;
export const probToDecimal = (p) => 1 / p;
export function fractionToDecimal(s) {
  const m = String(s).trim().match(/^(\d+(?:\.\d+)?)\s*[/-]\s*(\d+(?:\.\d+)?)$/);
  return m && Number(m[2]) > 0 ? 1 + Number(m[1]) / Number(m[2]) : NaN;
}
export function decimalToFraction(d) {
  const x = d - 1;
  let best = [Math.round(x), 1], err = Math.abs(x - best[0]);
  for (let den = 1; den <= 100 && err > 1e-9; den++) {
    const num = Math.round(x * den), e = Math.abs(x - num / den);
    if (e < err - 1e-12) { best = [num, den]; err = e; }
  }
  return `${best[0]}/${best[1]}`;
}
// Reads any format: -110, +150, 2.5, 5/2.
export function parseOdds(raw) {
  const s = String(raw ?? '').trim().replace(/\s+/g, '');
  if (!s) return NaN;
  if (/[/]/.test(s)) return fractionToDecimal(s);
  if (/^(even|evens|ev|pk)$/i.test(s)) return 2;
  const n = Number(s);
  if (!Number.isFinite(n)) return NaN;
  if (/^[+-]/.test(s) || Math.abs(n) >= 100) return Math.abs(n) < 100 ? NaN : americanToDecimal(n);
  return n > 1 ? n : NaN;
}
// Removes the bookmaker's margin from a two-way market.
export function noVig(d1, d2) {
  const p1 = 1 / d1, p2 = 1 / d2, book = p1 + p2;
  // Proportional: share the margin by size.
  const prop = [p1 / book, p2 / book];
  // Power method: find k with p1^k + p2^k = 1 (gives the favorite a bit more, matching the favorite-longshot bias).
  let lo = 0.5, hi = 2;
  for (let i = 0; i < 60; i++) { const k = (lo + hi) / 2; (p1 ** k + p2 ** k > 1 ? (lo = k) : (hi = k)); }
  const k = (lo + hi) / 2;
  // Shin method: models the margin as protection against insiders; close to power for two-way markets.
  const shinP = (z) => [p1, p2].map((q) => (Math.sqrt(z * z + (4 * (1 - z) * q * q) / book) - z) / (2 * (1 - z)));
  let zl = 0, zh = 0.4;
  for (let i = 0; i < 60; i++) { const z = (zl + zh) / 2; (shinP(z).reduce((x, y) => x + y) > 1 ? (zl = z) : (zh = z)); }
  return { hold: 1 - 1 / book, overround: book - 1, prop, power: [p1 ** k, p2 ** k], shin: shinP((zl + zh) / 2) };
}
export const ev = (p, d, stake = 100) => stake * (p * (d - 1) - (1 - p));
export const kelly = (p, d) => Math.max(0, (p * d - 1) / (d - 1));
export const parlayDecimal = (ds) => ds.reduce((a, d) => a * d, 1);

// ── formatting ──
const fmtAm = (a) => (!Number.isFinite(a) ? '—' : Math.abs(a - 100) < 0.5 && a > 0 ? '+100' : a > 0 ? `+${Math.round(a)}` : `${Math.round(a)}`);
const fmtPct = (p, dp = 1) => (Number.isFinite(p) ? `${(p * 100).toFixed(dp)}%` : '—');
const fmtMoney = (x) => (Number.isFinite(x) ? `${x < 0 ? '−' : ''}$${Math.abs(x).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—');
const fmtDec = (d) => (Number.isFinite(d) ? d.toFixed(2) : '—');

// ── page ──
const field = (id, label, value = '', extra = '') => `<label class="calc-f"><span>${label}</span><input id="${id}" value="${value}" inputmode="decimal" autocomplete="off" ${extra}></label>`;
// Odds fields get a +/- button, since phone number pads often have no minus key.
const oddsField = (id, label, value = '', extra = '') => `<div class="calc-f calc-odds"><label for="${id}">${label}</label><div class="calc-odds-in"><button type="button" class="calc-sign" data-sign="${id}" aria-label="Switch plus or minus">±</button><input id="${id}" value="${value}" inputmode="decimal" autocomplete="off" ${extra}></div></div>`;

export function calculatorPageHTML() {
  return `<div class="calc" id="calc">
    <p class="calc-lead">Type odds the way you see them: American (-110, +150), decimal (2.50) or fractional (5/2). Everything updates as you type.</p>
    <div class="calc-grid">
      <section class="panel calc-card" id="c-pay">
        <h2>Payout</h2>
        <div class="calc-row">${oddsField('pay-odds', 'Odds', '-110')}${field('pay-stake', 'Stake ($)', '100')}</div>
        <dl class="calc-out"><div><dt>To win</dt><dd id="pay-win">—</dd></div><div><dt>Total return</dt><dd id="pay-ret">—</dd></div><div><dt>Break-even win rate</dt><dd id="pay-be">—</dd></div></dl>
      </section>
      <section class="panel calc-card" id="c-conv">
        <h2>Odds converter</h2>
        <div class="calc-row">${oddsField('conv-odds', 'Odds', '+150')}</div>
        <dl class="calc-out"><div><dt>American</dt><dd id="conv-am">—</dd></div><div><dt>Decimal</dt><dd id="conv-dec">—</dd></div><div><dt>Fractional</dt><dd id="conv-frac">—</dd></div><div><dt>Implied chance</dt><dd id="conv-p">—</dd></div></dl>
        <div class="calc-row">${field('conv-prob', 'Or a win chance (%)', '', 'placeholder="e.g. 60"')}</div>
        <p class="calc-note" id="conv-fair"></p>
      </section>
      <section class="panel calc-card" id="c-vig">
        <h2>Remove the vig</h2>
        <p class="calc-note">Both sides of one bet, such as a moneyline or the two sides of a spread.</p>
        <div class="calc-row">${oddsField('vig-a', 'Side A', '-150')}${oddsField('vig-b', 'Side B', '+130')}</div>
        <dl class="calc-out"><div><dt>Book's hold</dt><dd id="vig-hold">—</dd></div><div><dt>Fair chance A</dt><dd id="vig-pa">—</dd></div><div><dt>Fair chance B</dt><dd id="vig-pb">—</dd></div><div><dt>Fair odds</dt><dd id="vig-fair">—</dd></div></dl>
        <p class="calc-note" id="vig-power"></p>
      </section>
      <section class="panel calc-card" id="c-ev">
        <h2>Expected value and bet size</h2>
        <p class="calc-note">Your own chance that the bet wins, against the price you'd get.</p>
        <div class="calc-row">${oddsField('ev-odds', 'Odds', '+220')}${field('ev-prob', 'Your win chance (%)', '39')}</div>
        <div class="calc-row">${field('ev-bank', 'Bankroll ($)', '1000')}</div>
        <dl class="calc-out"><div><dt>Edge</dt><dd id="ev-edge">—</dd></div><div><dt>Expected profit per $100</dt><dd id="ev-ev">—</dd></div><div><dt>Kelly stake</dt><dd id="ev-kelly">—</dd></div><div><dt>Quarter Kelly (max 3%)</dt><dd id="ev-qk">—</dd></div></dl>
        <p class="calc-note">Kelly is the stake that grows a bankroll fastest if your chance is exactly right. It never is, so most bettors use a quarter of it or less, and never more than about 3% of the bankroll on one bet.</p>
      </section>
      <section class="panel calc-card" id="c-tease">
        <h2>Teaser break-even</h2>
        <p class="calc-note">A teaser moves every line in your favor (usually 6 points in the NFL) but every leg has to win.</p>
        <div class="calc-row">${field('tz-legs', 'Legs', '2')}${oddsField('tz-odds', 'Teaser price', '-120')}</div>
        <dl class="calc-out"><div><dt>Each leg must win</dt><dd id="tz-be">—</dd></div><div><dt>Whole teaser must win</dt><dd id="tz-all">—</dd></div></dl>
        <p class="calc-note">Six-point NFL teasers have historically only paid off on legs that cross both 3 and 7, like moving a +1.5 underdog to +7.5 or a -7.5 favorite to -1.5.</p>
      </section>
      <section class="panel calc-card calc-wide" id="c-par">
        <h2>Parlay</h2>
        <div class="calc-legs" id="par-legs">${['-110', '-110', ''].map((v, i) => oddsField(`par-${i}`, `Leg ${i + 1}`, v, 'data-leg')).join('')}</div>
        <div class="calc-row"><button type="button" class="calc-btn" id="par-add">Add a leg</button>${field('par-stake', 'Stake ($)', '10')}</div>
        <dl class="calc-out"><div><dt>Parlay odds</dt><dd id="par-odds">—</dd></div><div><dt>To win</dt><dd id="par-win">—</dd></div><div><dt>Chance all legs hit</dt><dd id="par-p">—</dd></div><div><dt>Book's edge on the parlay</dt><dd id="par-hold">—</dd></div></dl>
        <p class="calc-note">"Chance all legs hit" treats each leg as a fair coin at its price, after taking out a standard 4.5% margin per leg, and assumes the legs don't affect each other. With every leg at -110, the book's cut grows from 4.5% on one bet to about 9% on 2 legs, 13% on 3 and 24% on 6.</p>
      </section>
    </div>
    <p class="muted pj-fine">For information and entertainment only. Not betting advice, and we don't take bets. You must be 21+ and physically in New York or New Jersey to bet there. Gambling problem? In New York, call 1-877-8-HOPENY or text HOPENY (467369). In New Jersey, call 1-800-GAMBLER. Self-exclusion: <a href="https://gaming.ny.gov/voluntary-self-exclusion" rel="noopener" target="_blank">NYS Gaming Commission</a>.</p>
  </div>`;
}

export function initCalculator(root = document) {
  const $ = (id) => root.getElementById ? root.getElementById(id) : root.querySelector(`#${id}`);
  const calc = $('calc');
  if (!calc || calc.dataset.ready) return;
  calc.dataset.ready = '1';
  const set = (id, text) => { const el = $(id); if (el) el.textContent = text; };
  const num = (id) => Number(String($(id)?.value || '').replace(/[$,%\s]/g, ''));
  const odds = (id) => parseOdds($(id)?.value);

  // Prefill from the Betting Projector ("?odds=+220&p=0.39").
  const q = new URLSearchParams(location.search);
  if (q.get('odds')) { $('ev-odds').value = q.get('odds'); $('pay-odds').value = q.get('odds'); $('conv-odds').value = q.get('odds'); }
  if (q.get('p')) $('ev-prob').value = (Number(q.get('p')) * 100).toFixed(1);
  if (q.get('a')) $('vig-a').value = q.get('a');
  if (q.get('b')) $('vig-b').value = q.get('b');

  const update = () => {
    let d = odds('pay-odds'); const stake = num('pay-stake');
    set('pay-win', fmtMoney(stake * (d - 1))); set('pay-ret', fmtMoney(stake * d)); set('pay-be', fmtPct(impliedProb(d), 2));

    d = odds('conv-odds');
    set('conv-am', fmtAm(decimalToAmerican(d))); set('conv-dec', fmtDec(d)); set('conv-frac', Number.isFinite(d) ? decimalToFraction(d) : '—'); set('conv-p', fmtPct(impliedProb(d)));
    const pp = num('conv-prob') / 100;
    set('conv-fair', pp > 0 && pp < 1 ? `A ${fmtPct(pp)} chance is fair at ${fmtAm(decimalToAmerican(probToDecimal(pp)))} (${fmtDec(probToDecimal(pp))} decimal). Any better price is a value bet.` : '');

    const a = odds('vig-a'), b = odds('vig-b');
    if (Number.isFinite(a) && Number.isFinite(b)) {
      const v = noVig(a, b);
      set('vig-hold', fmtPct(v.hold, 2)); set('vig-pa', fmtPct(v.prop[0])); set('vig-pb', fmtPct(v.prop[1]));
      set('vig-fair', `${fmtAm(decimalToAmerican(1 / v.prop[0]))} / ${fmtAm(decimalToAmerican(1 / v.prop[1]))}`);
      set('vig-power', `Other ways to split the margin, which take more of it out of the underdog (long shots tend to be overpriced): power method A ${fmtPct(v.power[0])}, B ${fmtPct(v.power[1])}; Shin method A ${fmtPct(v.shin[0])}, B ${fmtPct(v.shin[1])}.`);
    } else ['vig-hold', 'vig-pa', 'vig-pb', 'vig-fair', 'vig-power'].forEach((id) => set(id, id === 'vig-power' ? '' : '—'));

    d = odds('ev-odds'); const p = num('ev-prob') / 100, bank = num('ev-bank');
    if (Number.isFinite(d) && p > 0 && p < 1) {
      const edge = p * d - 1, k = kelly(p, d);
      set('ev-edge', `${edge >= 0 ? '+' : ''}${(edge * 100).toFixed(1)}%`); set('ev-ev', fmtMoney(ev(p, d)));
      set('ev-kelly', k > 0 ? `${fmtPct(k)} · ${fmtMoney(k * bank)}` : 'No bet'); const qk = Math.min(k / 4, 0.03); set('ev-qk', k > 0 ? `${fmtPct(qk)} · ${fmtMoney(qk * bank)}` : 'No bet');
      $('c-ev').classList.toggle('ev-pos', edge > 0); $('c-ev').classList.toggle('ev-neg', edge <= 0);
    } else ['ev-edge', 'ev-ev', 'ev-kelly', 'ev-qk'].forEach((id) => set(id, '—'));

    const tn = Math.round(num('tz-legs')), td = odds('tz-odds');
    if (tn >= 2 && tn <= 10 && Number.isFinite(td)) { set('tz-all', fmtPct(1 / td)); set('tz-be', fmtPct((1 / td) ** (1 / tn))); } else ['tz-all', 'tz-be'].forEach((id) => set(id, '—'));
    const legs = [...calc.querySelectorAll('[data-leg]')].map((el) => parseOdds(el.value)).filter(Number.isFinite);
    if (legs.length >= 2) {
      const pd = parlayDecimal(legs), ps = num('par-stake');
      const fairP = legs.reduce((acc, x) => acc * Math.min(0.999, (1 / x) / 1.045), 1);
      set('par-odds', `${fmtAm(decimalToAmerican(pd))} (${fmtDec(pd)})`); set('par-win', fmtMoney(ps * (pd - 1)));
      set('par-p', fmtPct(fairP)); set('par-hold', fmtPct(1 - fairP * pd));
    } else ['par-odds', 'par-win', 'par-p', 'par-hold'].forEach((id) => set(id, '—'));
  };
  calc.addEventListener('input', update);
  calc.addEventListener('click', (e) => {
    const b = e.target.closest('[data-sign]');
    if (!b) return;
    const input = $(b.dataset.sign);
    const v = input.value.trim();
    input.value = v.startsWith('-') ? `+${v.slice(1)}` : v.startsWith('+') ? `-${v.slice(1)}` : v ? `-${v}` : '-';
    input.focus();
    update();
  });
  $('par-add').addEventListener('click', () => {
    const box = $('par-legs'), n = box.querySelectorAll('[data-leg]').length;
    if (n >= 10) return;
    box.insertAdjacentHTML('beforeend', oddsField(`par-${n}`, `Leg ${n + 1}`, '', 'data-leg'));
    box.lastElementChild.querySelector('input').focus();
  });
  update();
}
