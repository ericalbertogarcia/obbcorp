import { getStore } from '@netlify/blobs';
import type { Config } from '@netlify/functions';

const SITE = 'https://www.nysportsbar.com';
const POLLS_TTL = 5 * 60_000;
const TEST_POLL = { id: 'test', options: [{ id: 'a' }, { id: 'b' }] };

type Poll = { id: string; options: { id: string }[] };
let polls: Poll[] = [];
let pollsAt = 0;

// The site's own poll list decides which votes are valid, so nobody can fill the store with made-up polls.
async function findPoll(id: string): Promise<Poll | undefined> {
  if (id === TEST_POLL.id) return TEST_POLL;
  if (Date.now() - pollsAt > POLLS_TTL) {
    const res = await fetch(`${SITE}/data/polls.json`, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`polls.json: HTTP ${res.status}`);
    polls = Object.values(await res.json());
    pollsAt = Date.now();
  }
  return polls.find((p) => p.id === id);
}

// Each vote is its own entry rather than a number that gets rewritten, so votes cast at the same moment all count.
async function countVotes(store: ReturnType<typeof getStore>, poll: Poll) {
  const counts: Record<string, number> = Object.fromEntries(poll.options.map((o) => [o.id, 0]));
  const prefix = `votes/${poll.id}/`;
  for await (const page of store.list({ prefix, paginate: true })) {
    for (const { key } of page.blobs) {
      const choice = key.slice(prefix.length).split('/')[0];
      if (choice in counts) counts[choice] += 1;
    }
  }
  return counts;
}

export default async (req: Request) => {
  // The site is on another domain, so the browser needs permission to read the answer.
  const headers = {
    'access-control-allow-origin': SITE,
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'content-type',
    'access-control-max-age': '86400',
    'cache-control': 'no-store',
  };
  const reply = (status: number, body: unknown) => Response.json(body, { status, headers });
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });

  try {
    const body = req.method === 'POST' ? await req.json().catch(() => null) : null;
    const id = req.method === 'POST' ? body?.id : new URL(req.url).searchParams.get('id');
    const poll = typeof id === 'string' ? await findPoll(id) : undefined;
    if (!poll) return reply(404, { error: 'No such poll' });

    const store = getStore({ name: 'fan-votes', consistency: 'strong' });
    if (req.method === 'POST') {
      const { choice, voter } = body;
      if (!poll.options.some((o) => o.id === choice)) return reply(400, { error: 'No such choice' });
      if (typeof voter !== 'string' || !/^[a-z0-9-]{16,64}$/i.test(voter)) return reply(400, { error: 'Bad voter ID' });
      const { modified } = await store.set(`voters/${poll.id}/${voter}`, '1', { onlyIfNew: true });
      if (modified) await store.set(`votes/${poll.id}/${choice}/${voter}`, '1');
    }
    return reply(200, { counts: await countVotes(store, poll) });
  } catch (err) {
    console.error(err);
    return reply(500, { error: 'Something went wrong' });
  }
};

export const config: Config = {
  path: '/vote',
  method: ['GET', 'POST', 'OPTIONS'],
  rateLimit: { windowSize: 60, windowLimit: 40, aggregateBy: ['ip', 'domain'] },
};
