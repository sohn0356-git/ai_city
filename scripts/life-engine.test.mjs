import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { gunzipSync } from 'node:zlib';
import { join } from 'node:path';
import { createLife, advanceLife, validateLife, startAction } from '../src/simulation/engine.mjs';
import {
  DEFAULT_RULES,
  pointFor,
  routePoints,
  MINUTE,
  validateRequest,
} from '../src/simulation/catalog.mjs';
import {
  replayLife,
  projectLife,
  compactReplay,
  lifeWorld,
  archiveDay,
} from '../src/simulation/replay.mjs';
import { tickLife } from './tick-life.mjs';
const base = JSON.parse(await readFile('public/world.json', 'utf8'));
const start = Date.parse('2026-11-18T00:00:00Z');
const make = () => createLife(base, { at: start, seed: 'test-world', survival: false });
const normalize = (s) => {
  const copy = structuredClone(s);
  delete copy.revision;
  return copy;
};

test('the same seed and elapsed time produce the same world regardless of tick batching', () => {
  const direct = make(),
    batched = make();
  advanceLife(direct, start + 3 * 3600000);
  for (let t = start + 5 * MINUTE; t <= start + 3 * 3600000; t += 5 * MINUTE)
    advanceLife(batched, t);
  assert.deepEqual(normalize(direct), normalize(batched));
  assert.equal(validateLife(direct), true);
});

test('movement accepts explicit endpoints, path and duration and cannot teleport early', () => {
  const state = make(),
    actor = state.actors[0];
  actor.active = null;
  actor.queue = [];
  const from = actor.placeId,
    to = from === 'farm' ? 'hall' : 'farm';
  const path = routePoints(pointFor(state, actor, from), pointFor(state, actor, to));
  const action = startAction(
    state,
    actor,
    { type: 'move', params: { from, to, path, durationSeconds: 120 } },
    start,
  );
  assert.equal(Date.parse(action.endsAt) - Date.parse(action.startsAt), 120000);
  advanceLife(state, start + 60000);
  assert.equal(actor.placeId, from);
  const frame = projectLife(state, start + 90000);
  assert.notDeepEqual(lifeWorld(base, frame.state, frame.at).lifeActivities[actor.id].x, path[0].x);
  advanceLife(state, start + 120000);
  assert.equal(actor.placeId, to);
  assert.throws(
    () =>
      startAction(
        state,
        actor,
        { type: 'rest', params: { placeId: to, durationSeconds: 60 } },
        start + 120000,
      ),
    /overlapping/,
  );
  assert.throws(
    () =>
      validateRequest(state, actor, {
        type: 'move',
        params: { from: 'unknown', to, path, durationSeconds: 120 },
      }),
    /endpoints/,
  );
});

test('food, energy and HP remain bounded and actors keep taking actions for a full day', () => {
  const state = make();
  advanceLife(state, start + 86400000);
  assert.equal(validateLife(state), true);
  for (const type of [
    'move',
    'work',
    'rest',
    'eat',
    'social',
    'prepare',
    'search',
    'fight',
    'explore',
  ])
    assert(
      state.logs.some((r) => r.type === type),
      type,
    );
  assert(state.actors.every((a) => a.sequence > 30 && a.active));
  assert(state.resources.food >= 0 && state.resources.materials >= 0);
  for (const actor of state.actors)
    assert(actor.energy >= 0 && actor.energy <= 100 && actor.hp > 0);
});

test('settlement and projection are idempotent and never rewrite legacy source data', () => {
  const baseline = JSON.stringify(base),
    state = make();
  advanceLife(state, start + 7200000);
  const before = JSON.stringify(state);
  advanceLife(state, start + 7200000);
  assert.equal(JSON.stringify(state), before);
  projectLife(state, start + 7200000 + 5 * MINUTE);
  assert.equal(JSON.stringify(state), before);
  for (let i = 0; i < 5; i++) replayLife(state, start + 30 * MINUTE);
  assert.equal(JSON.stringify(state), before);
  assert.equal(JSON.stringify(base), baseline);
  assert.equal(
    new Set(state.ledger.adventureRewards.map((r) => r.id)).size,
    state.ledger.adventureRewards.length,
  );
});

test('exploration preserves composite parameters, returns, and awards only actual unique combat', () => {
  const state = make();
  advanceLife(state, start + 86400000);
  const trips = state.logs.filter((r) => r.type === 'explore');
  assert(trips.length);
  for (const trip of trips) {
    assert.equal(trip.after.placeId, trip.params.returnTo);
    assert(
      Date.parse(trip.endsAt) - Date.parse(trip.startsAt) <= trip.params.timeLimitMinutes * MINUTE,
    );
  }
  for (const log of state.logs.filter((r) => r.type === 'fight')) {
    const reward = state.ledger.adventureRewards.find((r) => r.id === log.id);
    assert(reward);
    assert.equal(reward.xp, reward.firstKill ? log.combat.monster.level : 0);
    if (reward.outcome !== 'victory') assert.equal(reward.xp, 0);
    assert(log.parentId && log.combat.turns.length);
  }
});

test('replay uses stored outcomes and matches the authoritative actor state at the end', () => {
  const state = make();
  advanceLife(state, start + 7200000);
  const frame = replayLife(state, Date.parse(state.updatedAt));
  for (const actor of state.actors) {
    const seen = frame.actors.find((a) => a.id === actor.id);
    assert.equal(seen.placeId, actor.placeId);
    assert.equal(seen.energy, actor.energy);
    assert.equal(seen.hp, actor.hp);
    assert.equal(seen.combatXp, actor.player.combatXp);
  }
  assert.deepEqual(frame.resources, state.resources);
  const before = JSON.stringify(state);
  lifeWorld(base, state, start + 30 * MINUTE, { replay: true });
  assert.equal(JSON.stringify(state), before);
});

test('checkpoints compact the replay buffer without changing retained frames', () => {
  const state = make();
  advanceLife(state, start + 7200000);
  const time = Date.parse(state.logs.at(-10).endsAt),
    before = replayLife(state, time);
  compactReplay(state, { maxLogs: 100 });
  assert.deepEqual(replayLife(state, time), before);
  assert(state.logs.length <= 100);
  assert.equal(validateLife(state), true);
});

test('saved day playback never exposes the next day or future rewards', () => {
  const state = make();
  advanceLife(state, start + 86400000 + 3600000);
  const archive = archiveDay(state, '2026-11-18');
  assert(archive);
  const end = Date.parse(archive.updatedAt);
  assert(end < start + 86400000);
  const frame = lifeWorld(base, archive, end, { replay: true });
  assert(frame.adventureRewards.every((r) => Date.parse(r.at) <= end));
  assert(frame.lifeLogs.every((r) => Date.parse(r.endsAt) <= end));
});

test('the worker preserves source world and continues appending the archive after buffer compaction', async () => {
  const root = await mkdtemp(join(tmpdir(), 'ai-city-life-'));
  await writeFile(join(root, 'world.json'), JSON.stringify(base));
  await tickLife({ now: start, root });
  const legacy = join(root, 'life/history/2026-11-18.json.gz');
  // A legacy archive may exceed V8's string limit; it must be kept byte-for-byte.
  const legacyBytes = Buffer.from('legacy archive sentinel');
  await writeFile(legacy, legacyBytes);
  const initialIndex = JSON.parse(await readFile(join(root, 'life/index.json'), 'utf8'));
  initialIndex.days.push({ day: '2026-11-18', path: 'life/history/2026-11-18.json.gz',
    encoding: 'gzip', startsAt: new Date(start - 60000).toISOString(),
    endsAt: new Date(start).toISOString(), actions: 1 });
  await writeFile(join(root, 'life/index.json'), JSON.stringify(initialIndex));
  const { unpackArchiveFields } = await import('../src/simulation/archive-fields.mjs');
  const { gzipSync } = await import('node:zlib');
  await tickLife({ now: start + 10 * MINUTE, root });
  // Convert only the test fixture to the previous plain hourly format.
  const partialIndex = JSON.parse(await readFile(join(root, 'life/index.json'), 'utf8'));
  const partialPath = join(root, partialIndex.days.find(e => e.path.includes('T')).path);
  const partial = unpackArchiveFields(JSON.parse(gunzipSync(await readFile(partialPath))));
  await writeFile(partialPath, gzipSync(JSON.stringify(partial)));
  for (let hour = 6; hour <= 18; hour += 6) await tickLife({ now: start + hour * 3600000, root });
  const index = JSON.parse(await readFile(join(root, 'life/index.json'), 'utf8'));
  assert.deepEqual(await readFile(legacy), legacyBytes);
  assert(index.days.some((entry) => entry.path.endsWith('2026-11-18.json.gz')));
  const archives = await Promise.all(index.days.filter(entry => entry.path.includes('T')).map(async (entry) =>
    unpackArchiveFields(JSON.parse(gunzipSync(await readFile(join(root, entry.path))).toString('utf8'))),
  ));
  const { readArchiveResponse, readGzipJSON } = await import('../src/simulation/archive-client.mjs');
  const { readLifeSnapshot } = await import('./life-snapshot.mjs');
  const latest = await readLifeSnapshot(root);
  assert.equal(index.snapshot.updatedAt, latest.updatedAt);
  const restored = await readArchiveResponse(
    new Response(await readFile(join(root, index.days.find(e => e.path.includes('T')).path))),
    async (path) => readGzipJSON(new Response(await readFile(join(root, path)))),
  );
  assert.deepEqual(restored.ledger, latest.ledger);
  assert.equal(restored.logs.length, archives[0].logs.length);
  assert.equal(archives[0].updatedAt, latest.updatedAt);
  const ids = archives.flatMap((archive) => archive.logs.map((log) => log.id));
  assert(ids.length > latest.logs.length);
  assert.equal(new Set(ids).size, ids.length);
  assert(partial.logs.every(log => ids.includes(log.id)));
  for (let i = 1; i < archives.length; i++)
    assert.equal(archives[i].updatedAt, archives[i - 1].replayStartsAt);
  assert.equal(
    JSON.stringify(JSON.parse(await readFile(join(root, 'world.json'), 'utf8'))),
    JSON.stringify(base),
  );
  assert.equal(validateLife(latest), true);
});

test('archive loading supports both raw gzip and browser-decoded JSON', async () => {
  const { gzipSync } = await import('node:zlib');
  const { readArchiveResponse } = await import('../src/simulation/archive-client.mjs');
  const state = make();
  advanceLife(state, start + MINUTE);
  const json = JSON.stringify(state);
  assert.deepEqual(await readArchiveResponse(new Response(gzipSync(json))), JSON.parse(json));
  assert.deepEqual(
    await readArchiveResponse(new Response(json, { headers: { 'Content-Encoding': 'gzip' } })),
    JSON.parse(json),
  );
});

test('short exploration budgets still reserve time for the return journey', () => {
  const state = createLife(base, {
    at: start,
    seed: 'test-world',
    survival: false,
    rules: {
      ...DEFAULT_RULES,
      exploration: { ...DEFAULT_RULES.exploration, timeLimitMinutes: 15 },
    },
  });
  advanceLife(state, start + 6 * 3600000);
  const trips = state.logs.filter((r) => r.composite);
  assert(trips.length);
  for (const trip of trips)
    assert(Date.parse(trip.endsAt) - Date.parse(trip.startsAt) <= 15 * MINUTE);
});

test('historical HP follows stored battle turns without recalculating combat', () => {
  const state = make();
  advanceLife(state, start + 6 * 3600000);
  const log = state.logs.find((r) => r.type === 'fight');
  assert(log);
  const at = Date.parse(log.startsAt) + (Date.parse(log.endsAt) - Date.parse(log.startsAt)) * 0.5;
  const result = lifeWorld(base, state, at, { replay: true }),
    player = result.players.find((p) => p.id === log.actorId);
  const index = Math.floor(0.5 * (log.combat.turns.length + 1));
  assert.equal(player.hp, index === 0 ? log.before.hp : log.combat.turns[index - 1].hp);
});

test('compressed current snapshot round-trips exactly and never falls back after corruption', async () => {
  const root = await mkdtemp(join(tmpdir(), 'ai-city-compressed-'));
  const { readLifeSnapshot, writeLifeSnapshot, snapshotPath } = await import('./life-snapshot.mjs');
  const state = make();
  const legacy = JSON.stringify(state);
  await writeFile(join(root, 'life.json'), legacy);
  assert.deepEqual(await readLifeSnapshot(root), JSON.parse(legacy));
  advanceLife(state, start + 600000);
  await writeLifeSnapshot(root, state);
  assert.deepEqual(await readLifeSnapshot(root), JSON.parse(JSON.stringify(state)));
  assert.equal(await readFile(join(root, 'life.json'), 'utf8'), legacy);
  await writeFile(join(root, snapshotPath), 'corrupted');
  await assert.rejects(readLifeSnapshot(root));
});

test('a slow decoded archive cannot overwrite newer playback or Live', async () => {
  const { createArchiveSelection } = await import('../src/simulation/archive-client.mjs');
  const loader = createArchiveSelection();
  let view = 'live', loading = false, error = false;
  const callbacks = {
    onStart: () => { loading = true; error = false; },
    onValue: value => { view = value.id; },
    onError: () => { error = true; },
    onFinish: () => { loading = false; },
  };
  const deferred = () => {
    let resolve, reject;
    const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
    return { promise, resolve, reject };
  };
  const a = deferred(), b = deferred();
  const first = loader.load(() => a.promise, callbacks);
  const second = loader.load(() => b.promise, callbacks);
  b.resolve({ id: 'B', replayActors: [], logs: [] });
  await second;
  a.resolve({ id: 'A', replayActors: [], logs: [] });
  await first;
  assert.deepEqual({ view, loading, error }, { view: 'B', loading: false, error: false });
  const c = deferred();
  const third = loader.load(() => c.promise, callbacks);
  loader.cancel();
  view = 'live'; loading = false;
  c.reject(Error('late decoding error'));
  await third;
  assert.deepEqual({ view, loading, error }, { view: 'live', loading: false, error: false });
});

test('hourly resident field dictionary is lossless, isolated and backward compatible', async () => {
  const { gzipSync } = await import('node:zlib');
  const { packArchiveFields, unpackArchiveFields } = await import('../src/simulation/archive-fields.mjs');
  const { readArchiveResponse } = await import('../src/simulation/archive-client.mjs');
  const state = make();
  advanceLife(state, start + MINUTE);
  const original = JSON.parse(JSON.stringify(state));
  const packed = packArchiveFields(original);
  assert.equal(packed.archiveEncoding, 'resident-fields-v1');
  assert.deepEqual(unpackArchiveFields(JSON.parse(JSON.stringify(packed))), original);
  assert.deepEqual(await readArchiveResponse(new Response(gzipSync(JSON.stringify(packed)))), original);
  assert.equal(unpackArchiveFields(original), original);
  const shared = { relationships: { friend: 8 }, skills: [], memory: ['one'] };
  const repeated = { logs: Array.from({length: 100}, (_, i) => ({id: i, ...shared, text: 'x'.repeat(1000) + i})) };
  const restored = unpackArchiveFields(JSON.parse(JSON.stringify(packArchiveFields(repeated))));
  assert.deepEqual(restored, repeated);
  restored.logs[0].relationships.friend = 0;
  assert.equal(restored.logs[1].relationships.friend, 8);
  const conflict = { logs: [{ relationships: shared.relationships, other: { $residentField: 0 } }] };
  assert.equal(packArchiveFields(conflict), conflict);
  assert.throws(() => unpackArchiveFields({archiveEncoding: 'resident-fields-v1', dictionary: [], archive: {$residentField: 1}}));
  assert.throws(() => unpackArchiveFields({archiveEncoding: 'future', dictionary: [], archive: {}}));
});


test('bounded replay decode rejects oversized raw and gzip data before JSON parse', async () => {
  const { gzipSync } = await import('node:zlib');
  const { readGzipJSON } = await import('../src/simulation/archive-client.mjs');
  const json = JSON.stringify({text: '한'.repeat(5000)});
  for (const data of [json, gzipSync(json)]) {
    await assert.rejects(readGzipJSON(new Response(data), {maxBytes: 1024}), /Archive too large/);
    assert.deepEqual(await readGzipJSON(new Response(data), {maxBytes: 20000}), JSON.parse(json));
  }
});
