// Runs the function against a local copy of Netlify's storage.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { BlobsServer } from '@netlify/blobs/server';
import { build } from 'esbuild';

const dir = await mkdtemp(path.join(tmpdir(), 'votes-'));
const token = 'local', siteID = 'local-site';
const server = new BlobsServer({ directory: dir, token });
const { port } = await server.start();
process.env.NETLIFY_BLOBS_CONTEXT = Buffer.from(JSON.stringify({ edgeURL: `http://localhost:${port}`, uncachedEdgeURL: `http://localhost:${port}`, token, siteID })).toString('base64');

const realFetch = globalThis.fetch;
globalThis.fetch = (url, opts) => (String(url?.url || url).endsWith('/data/polls.json')
  ? Promise.resolve(Response.json({ nyg: { id: 'real-1', options: [{ id: 'yes' }, { id: 'no' }] } })) : realFetch(url, opts));

const out = path.join(dir, 'vote.mjs');
await build({ entryPoints: ['netlify/functions/vote.mts'], bundle: true, platform: 'node', format: 'esm', outfile: out,
  banner: { js: "import{createRequire}from'module';const require=createRequire(import.meta.url);" } });
const { default: vote } = await import(out);
const url = 'http://x/vote';
const get = async (id) => { const r = await vote(new Request(`${url}?id=${id}`)); return [r.status, await r.json()]; };
const post = async (b) => { const r = await vote(new Request(url, { method: 'POST', body: typeof b === 'string' ? b : JSON.stringify(b) })); return [r.status, await r.json()]; };
const v = (n) => `voter-000000000-${String(n).padStart(4, '0')}`;

try {
  assert.deepEqual(await get('real-1'), [200, { counts: { yes: 0, no: 0 } }]);
  assert.deepEqual(await post({ id: 'real-1', choice: 'yes', voter: v(1) }), [200, { counts: { yes: 1, no: 0 } }]);
  assert.deepEqual(await post({ id: 'real-1', choice: 'no', voter: v(1) }), [200, { counts: { yes: 1, no: 0 } }], 'second vote ignored');
  await Promise.all(Array.from({ length: 30 }, (_, i) => post({ id: 'real-1', choice: i % 3 ? 'yes' : 'no', voter: v(100 + i) })));
  assert.deepEqual(await get('real-1'), [200, { counts: { yes: 21, no: 10 } }], 'votes cast together all count');
  assert.equal((await get('made-up'))[0], 404);
  assert.equal((await post({ id: 'real-1', choice: 'maybe', voter: v(2) }))[0], 400);
  assert.equal((await post({ id: 'real-1', choice: 'yes', voter: '../x' }))[0], 400);
  assert.equal((await post('not json'))[0], 404);
  assert.deepEqual((await get('test'))[1], { counts: { a: 0, b: 0 } }, 'test poll is separate');
  const pre = await vote(new Request(url, { method: 'OPTIONS' }));
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('access-control-allow-origin'), 'https://www.nysportsbar.com');
  console.log('all vote tests passed');
} finally { await server.stop(); await rm(dir, { recursive: true, force: true }); }
process.exit(0);
