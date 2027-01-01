// URLs and search-facing titles, shared by the browser app and scripts/build-pages.mjs
// so the prerendered pages and the live app always agree.

export const SITE_NAME = 'NY Sports Bar';
export const TAGLINE = 'New York sports, all in one place';

// Tab id (as used in the app) → URL segment. Segments match what fans search for.
export const TAB_PATHS = { news: '', results: 'results', rumors: 'rumors', injuries: 'injuries', roster: 'roster', moves: 'transactions', game: 'live', insiders: 'insiders', articles: 'articles', bars: 'bars' };
// Live and insider views change minute to minute and add little for search; they're noindexed.
export const INDEXED_TABS = ['news', 'results', 'rumors', 'injuries', 'roster', 'moves'];

// Site-wide sections beyond the team pages.
export const SECTIONS = {
  projector: {
    path: '/betting-projector/', label: 'Betting Projector',
    title: 'NY Betting Projector: Our Model vs. Vegas Lines | NY Sports Bar',
    h1: 'Betting Projector',
    description: 'Our model projects every upcoming Giants, Jets, Bills, Knicks, Nets, Rangers, Islanders and Devils game and compares it with the Vegas spread, total and moneyline, plus season futures odds.',
  },
  rumorsHub: {
    path: '/new-york-sports-rumors/', label: 'NY Sports Rumors',
    title: 'New York Sports Rumors Today: Giants, Jets, Knicks & More | NY Sports Bar',
    h1: 'New York Sports Rumors',
    description: 'Every New York sports trade and signing rumor in one place, updated all day: Giants, Jets, Bills, Yankees, Mets, Knicks, Nets, Liberty, Rangers, Islanders and Devils, with links to every original report.',
  },
  newsHub: {
    path: '/new-york-sports-news/', label: 'NY Sports News',
    title: 'New York Sports News Today: Giants, Jets, Knicks & More | NY Sports Bar',
    h1: 'New York Sports News',
    description: 'The latest New York sports news for all 11 teams in one place, updated all day: headlines, injuries, roster moves and today\'s games for the Giants, Jets, Bills, Yankees, Mets, Knicks, Nets, Liberty, Rangers, Islanders and Devils.',
  },
  touchdowns: {
    path: '/touchdown-odds/', label: 'TD Scorer Odds',
    title: 'Anytime TD Odds & xTD: Giants, Jets & Bills | NY Sports Bar',
    h1: 'TD Scorer Odds',
    description: 'Anytime touchdown chances and fair odds for every Giants, Jets and Bills player, built from expected touchdowns (xTD), red-zone usage, target share and other advanced metrics.',
  },
  calculator: {
    path: '/betting-calculator/', label: 'Betting Calculator',
    title: 'Betting Calculator: Odds, Payout, Parlay & Kelly | NY Sports Bar',
    h1: 'Betting Calculator',
    description: 'Free betting calculator: convert American, decimal and fractional odds, work out payouts, remove the vig to get fair odds, price a parlay, and size a bet with expected value and the Kelly criterion.',
  },
  videos: {
    path: '/videos/', label: 'Videos',
    title: 'New York Sports Videos & Highlights | NY Sports Bar',
    h1: 'New York Sports Videos',
    description: 'The newest highlights, press conferences and fan analysis videos for the Giants, Jets, Bills, Yankees, Mets, Knicks, Nets, Liberty, Devils, Rangers and Islanders. Watch right here.',
  },
  podcasts: {
    path: '/podcasts/', label: 'Podcasts',
    title: 'New York Sports Podcasts: Giants, Jets & More | NY Sports Bar',
    h1: 'New York Sports Podcasts',
    description: 'The newest episodes from the best Giants, Jets, Bills, Yankees, Mets, Knicks, Nets, Liberty, Devils, Rangers and Islanders podcasts, in one place. Press play right here.',
  },
  about: { path: '/about/', label: 'About', h1: 'About NY Sports Bar', title: 'About NY Sports Bar: New York Sports News, Rumors & Betting Tools', description: 'NY Sports Bar is an independent New York sports site covering all 11 local teams: news, trade rumors, injuries, scores, our own takes and data-driven betting tools.' },
  editorial: { path: '/editorial-policy/', label: 'Editorial policy', h1: 'Editorial Policy', title: 'Editorial Policy | NY Sports Bar', description: 'How NY Sports Bar collects and labels news and rumors, writes its takes, builds its betting projections and handles corrections.' },
  contact: { path: '/contact/', label: 'Contact', h1: 'Contact NY Sports Bar', title: 'Contact NY Sports Bar', description: 'Get in touch with NY Sports Bar: tips, corrections, creator requests and partnerships.' },
};

// Old section addresses → where they live now (futures odds moved into the Betting Projector). Fantasy football is
// off for the season, so /fantasy-football/ has no page and returns a real 404 rather than a soft redirect home.
export const MOVED = { '/futures/': '/betting-projector/' };

export function teamPath(team, tab = 'news') {
  const seg = TAB_PATHS[tab];
  return `/${team.slug}/${seg ? `${seg}/` : ''}`;
}

export function parsePath(pathname, teams) {
  const [slug = '', seg = ''] = pathname.split('/').filter(Boolean);
  // /takes/ lists the opinion pieces; /takes/<slug>/ is one piece.
  if (slug === 'takes') return { key: '', tab: '', section: 'takes', article: seg };
  if (slug === 'futures') return { key: '', tab: '', section: 'projector' };
  // /college-basketball/ is the tri-state hub; /college-basketball/<team slug>/ is one team.
  if (slug === 'college-basketball') return { key: '', tab: '', section: 'college', article: seg };
  const section = Object.keys(SECTIONS).find((k) => SECTIONS[k].path === `/${slug}/`);
  if (section) return { key: '', tab: '', section };
  const team = teams.find((t) => t.slug === slug);
  if (!team) return { key: '', tab: '' };
  const tab = Object.keys(TAB_PATHS).find((k) => TAB_PATHS[k] === seg) ?? '';
  return { key: team.key, tab };
}

const teamList = (teams) => teams.map((t) => t.name).join(', ').replace(/, ([^,]*)$/, ' and $1');

export function homeMeta(teams) {
  return {
    // The home page leads with the brand, so it doesn't compete with /new-york-sports-news/ for the same words.
    title: `${SITE_NAME}: Scores, Rumors, Injuries & Odds for Every NY Team`,
    h1: `${SITE_NAME}: Every New York Team in One Place`,
    description: `${SITE_NAME} puts New York sports all in one place: breaking news, live scores, trade rumors, injury updates and betting odds for the ${teamList(teams)}.`,
  };
}

// The year in New York, not UTC, so a title doesn't flip to next year at 7 p.m. ET on Dec. 31.
const nyYear = () => Number(new Date().toLocaleDateString('en-US', { timeZone: 'America/New_York', year: 'numeric' }));

export function teamMeta(t, tab = 'news', year = nyYear()) {
  const f = t.full;
  const m = {
    // "Rumors" stays out of the news title so the team's /rumors/ page is the one page targeting it.
    news: [`${f} News, Scores & Injury Updates`, `${f} News`,
      `The latest ${f} news, updated every few minutes: breaking headlines, beat reporter updates, trade rumors, injuries, live scores and betting odds.`],
    results: [`${f} Scores, Results & Betting Record`, `${f} Results`,
      `Recent ${f} scores and results with box scores, plus their record against the spread and over/under results for every game.`],
    rumors: [`${f} Rumors Today: Trades, Signings & News`, `${f} Rumors`,
      `Latest ${f} trade rumors, free agent targets and signing buzz from ${t.name} beat reporters and national insiders, updated every few minutes.`],
    injuries: [`${f} Injury Report Today: Who's Out & Latest Updates`, `${f} Injury Report`,
      `${f} injury report and injury news: who's out, who's questionable and in-game injury updates from ${t.name} beat reporters.`],
    roster: [`${f} Roster ${year}`, `${f} Roster`,
      `The current ${f} roster with jersey numbers, positions and injury status, plus the latest ${t.name} roster moves.`],
    moves: [`${f} Transactions & Roster Moves`, `${f} Transactions`,
      `Every ${f} transaction: signings, trades, releases, call-ups and injured list moves, tracked as they happen.`],
    game: [`${f} Live Score & Play-by-Play`, `${f} Live`,
      `Live ${f} score, play-by-play, scoring plays, in-game injury updates and betting lines.`],
    articles: [`${f} Articles, Analysis & Opinion`, `${f} Articles`,
      `NYSB articles on the ${f}: analysis, by-the-numbers breakdowns and opinion, with every fact linked to its source.`],
    bars: [`${f} Bars: Where to Watch ${t.name} Games`, `${f} Bars`,
      `Bars where ${f} fans watch the game in and around New York: official team bars, fan club bars and fan favorites, with addresses and sources.`],
    insiders: [`${f} Beat Reporters & Insider Updates`, `${f} Insiders`,
      `Posts from the ${f} beat reporters and national insiders we follow, in one feed.`],
  }[tab] || [];
  return { title: `${m[0]} | ${SITE_NAME}`, h1: m[1], description: m[2] };
}

// "Minnesota Vikings" → "Vikings", keeping two-word nicknames whole.
export const nickname = (full = '') => full.match(/(Red Wings|Maple Leafs|Blue Jackets|Golden Knights|Trail Blazers|Red Sox|White Sox|Blue Jays|Hockey Club|\S+)$/)?.[1] || full;

// The upcoming game's injury report, or null when there isn't one (off day, offseason, or the game is over).
export function upcomingInjuries(info) {
  const g = info?.nextGame, r = info?.gameInjuries;
  if (!g || !r || g.state === 'post' || String(r.gameId) !== String(g.id) || Date.parse(g.date) < Date.now() - 864e5) return null;
  return { g, r };
}

// Before a game, the injuries page's title and description name the opponent and date.
export function teamPageMeta(t, tab, info) {
  const m = teamMeta(t, tab);
  const up = tab === 'injuries' && upcomingInjuries(info);
  if (!up) return m;
  const opp = nickname(up.g.opponent);
  const day = new Date(up.g.date).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric' });
  return { ...m, title: `${t.full} Injury Report vs ${opp} (${day}) | ${SITE_NAME}`,
    description: `${t.name} vs ${opp} injury report for ${day}: who's out, doubtful and questionable for both teams, plus every status change leading up to the game.` };
}
