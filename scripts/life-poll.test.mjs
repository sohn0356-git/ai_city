import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { emptyLife, loadLife } from '../src/hooks/life-poll.mjs';
const base = '/ai_city/';
const t1 = '2026-12-14T04:41:28.611Z', t2 = '2026-12-14T16:41:28.611Z';
const makeSnapshot = updatedAt => ({ schemaVersion: 1, updatedAt, actors: [], replayActors: [], logs: [] });
const makeIndex = (updatedAt, days = []) => ({ snapshot: { path:'life/current.json.gz',encoding:'gzip',updatedAt }, days });
const fixture = (index, value, { legacy = false } = {}) => {
  const calls = [];
  return { calls, fetcher: async url => {
    calls.push(url);
    if (url.endsWith('index.json')) return index ? Response.json(index) : new Response(null,{status:404});
    if (value === null) return new Response(null,{status:404});
    return legacy ? Response.json(value) : new Response(gzipSync(JSON.stringify(value)));
  }};
};

test('one initial decode, identical index polls preserve exact data identity and skip snapshot requests', async () => {
  const f = fixture(makeIndex(t1,[{path:'one'}]),makeSnapshot(t1));
  const value = await loadLife(base,emptyLife(),f);
  assert.deepEqual(f.calls,[base+'life/index.json',base+'life/current.json.gz']);
  f.calls.length = 0;
  for (let i=0;i<6;i++) assert.equal(await loadLife(base,value,f),value);
  assert.deepEqual(f.calls,Array(6).fill(base+'life/index.json'));
});

test('new valid snapshots load once; stale and mismatched references are rejected', async () => {
  const prior = await loadLife(base,emptyLife(),fixture(makeIndex(t1),makeSnapshot(t1)));
  const fresh = fixture(makeIndex(t2,[{path:'two'}]),makeSnapshot(t2));
  const next = await loadLife(base,prior,fresh);
  assert.equal(next.life.updatedAt,t2);
  assert.deepEqual(next.history,[{path:'two'}]);
  const stale = fixture(makeIndex(t1),makeSnapshot(t1));
  await assert.rejects(loadLife(base,next,stale),/Older life index/);
  assert.equal(stale.calls.length,1);
  const mismatch = fixture(makeIndex(t2),makeSnapshot(t1));
  await assert.rejects(loadLife(base,prior,mismatch),/Invalid life snapshot/);
  assert.equal(prior.life.updatedAt,t1);
  assert.equal((await loadLife(base,prior,fresh)).life.updatedAt,t2);
});

test('history changes alone update history, without downloading the unchanged world', async () => {
  const prior = await loadLife(base,emptyLife(),fixture(makeIndex(t1),makeSnapshot(t1)));
  const f=fixture(makeIndex(t1,[{path:'history'}]),null);
  const next=await loadLife(base,prior,f);
  assert.equal(next.life,prior.life);
  assert.deepEqual(next.history,[{path:'history'}]);
  assert.equal(f.calls.length,1);
  const manual=fixture(makeIndex(t1,[{path:'history'}]),makeSnapshot(t1));
  assert.equal(await loadLife(base,next,{...manual,force:true}),next);
  assert.equal(manual.calls.length,2);
});

test('aborted decode cannot become accepted; a failed fetch can be retried', async () => {
  const prior = await loadLife(base,emptyLife(),fixture(makeIndex(t1),makeSnapshot(t1)));
  const controller = new AbortController();
  const f=fixture(makeIndex(t2),makeSnapshot(t2));
  await assert.rejects(loadLife(base,prior,{signal:controller.signal,fetcher:async url=>{
    const response=await f.fetcher(url);
    if(url.endsWith('.gz')) controller.abort();
    return response;
  }}),{name:'AbortError'});
  assert.equal(prior.life.updatedAt,t1);
  assert.equal((await loadLife(base,prior,f)).life.updatedAt,t2);
});

test('legacy fallback reads JSON, but a missing index cannot downgrade an accepted indexed snapshot', async () => {
  const f = fixture(null,makeSnapshot(t1),{legacy:true});
  assert.equal((await loadLife(base,emptyLife(),f)).life.updatedAt,t1);
  assert.deepEqual(f.calls,[base+'life/index.json',base+'life.json']);
  const modern=await loadLife(base,emptyLife(),fixture(makeIndex(t2),makeSnapshot(t2)));
  await assert.rejects(loadLife(base,modern,f),/Older life index/);
  const missing=emptyLife();
  assert.equal(await loadLife(base,missing,fixture(null,null)),missing);
});
