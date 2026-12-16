// Fan vote shown under a team's take. Questions live in sports/data/polls.json; votes are counted by the
// service at config.json's "pollApi". With no pollApi set, the vote doesn't show at all.
//   GET  {pollApi}?id=<poll id>            → { "counts": { "<option id>": 12, … } }
//   POST {pollApi}  { "id", "choice", "voter" } → the same, with the new vote included
// "voter" is a random ID this browser keeps, so one browser counts once per poll. The counter's code is on the
// votes-service branch (Netlify project nysportsbar-votes).

const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Percentages from a handful of votes mislead, so results open once this many fans have voted.
export const MIN_VOTES = 10;

export async function loadPoll(api, id) {
  const res = await fetch(`${api}?id=${encodeURIComponent(id)}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()).counts || {};
}

export async function sendVote(api, id, choice, voter) {
  const res = await fetch(api, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, choice, voter }) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()).counts || {};
}

export function pollHTML(poll, { counts = {}, mine = '', error = '' } = {}) {
  if (!poll) return '';
  const total = poll.options.reduce((n, o) => n + (counts[o.id] || 0), 0);
  const open = mine && total >= MIN_VOTES;
  const choices = poll.options.map((o) => {
    if (!mine) return `<button type="button" class="vote" data-vote="${esc(o.id)}">${esc(o.label)}</button>`;
    const pct = total ? Math.round(((counts[o.id] || 0) / total) * 100) : 0;
    return `<div class="vote done ${mine === o.id ? 'mine' : ''}">${open ? `<span class="fill" style="width:${pct}%"></span>` : ''}
      <span class="lbl">${esc(o.label)}${mine === o.id ? ' <small>Your vote</small>' : ''}</span>${open ? `<b>${pct}%</b>` : ''}</div>`;
  }).join('');
  const votes = `${total.toLocaleString('en-US')} ${total === 1 ? 'vote' : 'votes'}`;
  const note = error || (!mine ? 'One tap, no sign-up. Vote to see what other fans think.' : open ? votes : `You're one of the first. Results open at ${MIN_VOTES} votes.`);
  return `<section class="panel poll" aria-label="Fan vote">
    <div class="section-title"><span>The Bar</span><span class="count">Fan vote</span></div>
    <h3>${esc(poll.question)}</h3>
    <div class="votes">${choices}</div>
    <p class="poll-note" role="status">${esc(note)}</p>
  </section>`;
}
