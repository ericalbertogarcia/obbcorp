// Cleans the merged news list before it is published: drops team tags that a headline doesn't support, folds
// near-duplicate headlines into one, and drops items about dates that haven't happened yet.
//
// Why: items arrive tagged with the team whose feed carried them, so a Jets feed story about the Giants or the
// Rams used to show up as a Jets rumor. Irrelevant, duplicated listings are what low-quality aggregators look
// like to readers and to Google.

// Nicknames of other pro teams. A headline that names one of these (or another New York team) but not the
// team it was filed under isn't about that team. Words that are also everyday headline words (Heat, Magic,
// Storm, Wild, Stars, Thunder, Aces, Twins, Blues…) are left out, and matching is case-sensitive, so they can't
// knock out a real story.
const OTHER_TEAMS = [
  // NFL
  'Cardinals', 'Falcons', 'Ravens', 'Panthers', 'Bears', 'Bengals', 'Browns', 'Cowboys', 'Broncos', 'Lions', 'Packers',
  'Texans', 'Colts', 'Jaguars', 'Chiefs', 'Raiders', 'Chargers', 'Rams', 'Dolphins', 'Vikings', 'Patriots', 'Saints',
  'Eagles', 'Steelers', '49ers', 'Seahawks', 'Buccaneers', 'Titans', 'Commanders',
  // NBA
  'Celtics', 'Hornets', 'Bulls', 'Cavaliers', 'Mavericks', 'Nuggets', 'Pistons', 'Warriors', 'Rockets', 'Pacers',
  'Clippers', 'Lakers', 'Grizzlies', 'Bucks', 'Timberwolves', 'Pelicans', '76ers', 'Sixers', 'Suns', 'Trail Blazers',
  'Spurs', 'Raptors', 'Wizards', 
  // NHL
  'Bruins', 'Sabres', 'Flames', 'Hurricanes', 'Blackhawks', 'Avalanche', 'Blue Jackets', 'Red Wings', 'Oilers',
  'Canucks', 'Golden Knights', 'Maple Leafs', 'Penguins', 'Kraken', 'Senators', 'Canadiens', 'Predators',
  'Flyers', 'Capitals', 'Utah Hockey Club', 'Mammoth',
  // MLB
  'Diamondbacks', 'Braves', 'Orioles', 'Red Sox', 'Cubs', 'White Sox', 'Guardians', 'Rockies', 'Tigers',
  'Astros', 'Royals', 'Dodgers', 'Marlins', 'Brewers', 'Athletics', 'Phillies', 'Pirates',
  'Padres', 'Mariners', 'Blue Jays', 'Nationals',
  // WNBA
  'Lynx', 'Sparks', 'Valkyries',
];

const words = (list, flags = 'i') => new RegExp(`\\b(?:${list.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\b`, flags);
const OTHER_RE = words(OTHER_TEAMS, '');

function teamMatchers(teams, rosters = {}) {
  const out = {};
  for (const t of teams) {
    const names = [t.name, t.full, ...(t.keywords || [])];
    const players = (rosters[t.key] || []).map((p) => p.name).filter((n) => n && n.includes(' '));
    out[t.key] = { self: words(names), players: players.length ? words(players) : null };
  }
  return out;
}

// Keep a team tag when the headline names the team or one of its players. Otherwise, drop it when the headline
// names some other team instead; if the headline names no team at all, keep it only if the summary names this one.
export function relevantTeams(item, teams, rosters = {}, matchers = teamMatchers(teams, rosters)) {
  const title = item.title || '', summary = item.summary || '';
  const mentions = (key, text) => matchers[key] && (matchers[key].self.test(text) || matchers[key].players?.test(text));
  const others = (key) => OTHER_RE.test(title) || teams.some((t) => t.key !== key && matchers[t.key].self.test(title));
  return (item.teams || []).filter((key) => {
    if (!matchers[key]) return false;
    if (mentions(key, title)) return true;
    if (others(key)) return false;
    return mentions(key, summary);
  });
}

const MONTHS = 'January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec';
const DATE_IN_TITLE = new RegExp(`\\b(${MONTHS})\\.? (\\d{1,2}),? (20\\d\\d)\\b`, 'g');

// "WNBA Game Summary - May 24, 2027" published in December is a placeholder for a game months away.
export function futureDated(title = '', now = Date.now()) {
  for (const m of title.matchAll(DATE_IN_TITLE)) {
    const t = Date.parse(`${m[1]} ${m[2]}, ${m[3]}`);
    if (!Number.isNaN(t) && t > now + 2 * 864e5) return true;
  }
  return false;
}

const STOP = new Set(['a', 'an', 'the', 'and', 'or', 'of', 'to', 'in', 'on', 'for', 'with', 'at', 'as', 'is', 'are', 'be', 'by', 'from', 'after', 'his', 'her', 'their']);
const tokens = (t = '') => new Set(t.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w && !STOP.has(w)).map((w) => w.replace(/s$/, '')));
const jaccard = (a, b) => { let i = 0; for (const x of a) if (b.has(x)) i++; return i / (a.size + b.size - i || 1); };
// Same story under two URLs: strip tracking, and match ESPN's story id across slugs.
const urlKey = (u = '') => {
  const espn = u.match(/espn\.com\/.*?\/(?:story|id)\/_\/id\/(\d+)/);
  if (espn) return `espn:${espn[1]}`;
  return u.replace(/[?#].*$/, '').replace(/\/$/, '').toLowerCase();
};

// Items must be sorted newest first; the newest copy is kept and gathers the others' team tags.
export function dedupeNews(items, threshold = 0.75) {
  const kept = [];
  const byUrl = new Map();
  for (const item of items) {
    const uk = urlKey(item.url);
    const tk = tokens(item.title);
    const t = Date.parse(item.published);
    const twin = byUrl.get(uk) || kept.find((k) => (k.source === item.source || !k.source || !item.source) && Math.abs(Date.parse(k.published) - t) < 3 * 864e5 && jaccard(k._tk, tk) >= threshold);
    if (twin) { twin.teams = [...new Set([...twin.teams, ...(item.teams || [])])]; continue; }
    const copy = { ...item, _tk: tk };
    kept.push(copy);
    if (uk) byUrl.set(uk, copy);
  }
  return kept.map(({ _tk, ...rest }) => rest);
}

export function cleanNews(news, teams, rosters = {}, now = Date.now()) {
  const matchers = teamMatchers(teams, rosters);
  const tagged = [];
  for (const n of news) {
    if (futureDated(n.title, now)) continue;
    const keys = relevantTeams(n, teams, rosters, matchers);
    if (keys.length) tagged.push({ ...n, teams: keys });
  }
  return dedupeNews(tagged);
}
