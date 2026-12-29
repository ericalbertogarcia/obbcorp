// Source grades for headlines: who is reporting, so readers can weigh a rumor. Our own editorial rule,
// explained on the editorial policy page. Matched on the outlet name or domain the feed gives us.
//   A · National insider / major outlet: national reporters and outlets with their own sourcing.
//   B · Local beat: the New York papers, local TV and team-dedicated reporters.
//   C · Blog or aggregator: fan blogs and rumor roundups that mostly relay other outlets' reports.
const A = ['espn', 'the athletic', 'nytimes', 'new york times', 'nfl.com', 'nfl network', 'nba.com', 'mlb.com', 'nhl.com', 'wnba.com', 'yahoo sports', 'cbs sports', 'cbssports', 'fox sports', 'si.com', 'sports illustrated', 'usa today', 'associated press', 'ap news', 'nbc sports', 'the ringer', 'bleacher report', 'sportsnet', 'tsn'];
const B = ['new york post', 'nypost', 'ny post', 'newsday', 'daily news', 'nydailynews', 'sny', 'yes network', 'msg', 'nj.com', 'northjersey', 'the record', 'buffalo news', 'buffalonews', 'wgr', 'wfan', 'giants.com', 'newyorkjets', 'buffalobills', 'yankees', 'mets', 'nyknicks', 'brooklynnets', 'nyliberty', 'njdevils', 'nyrangers', 'nyislanders', 'amny', 'gothamist', 'roster tracker'];
const C = ['rumors', 'rumours', 'sb nation', 'bigblueview', 'ganggreennation', 'buffalorumblings', 'pinstripealley', 'amazinavenue', 'postingandtoasting', 'netsdaily', 'blueshirtbanter', 'lighthousehockey', 'allaboutthejersey', 'fansided', 'clutchpoints', 'sportskeeda', 'yardbarker', 'heavy', 'essentiallysports', 'blog', 'msn'];

export function sourceGrade(source = '') {
  const s = String(source).toLowerCase();
  if (C.some((w) => s.includes(w))) return 'C';
  if (A.some((w) => s.includes(w))) return 'A';
  if (B.some((w) => s.includes(w))) return 'B';
  return '';
}
export const GRADE_LABEL = { A: 'National', B: 'Local beat', C: 'Blog/roundup' };
export const gradeBadge = (source) => { const g = sourceGrade(source); return g ? `<span class="grade g${g}" title="Source grade ${g}: ${GRADE_LABEL[g]}">${g} · ${GRADE_LABEL[g]}</span>` : ''; };
export const GRADE_LEGEND = '<p class="grade-legend">Source grades: <span class="grade gA">A · National</span> national insiders and major outlets · <span class="grade gB">B · Local beat</span> New York papers, local TV and team reporters · <span class="grade gC">C · Blog/roundup</span> fan blogs and rumor roundups that relay other reports. <a href="/editorial-policy/#grades">How we grade</a></p>';
