import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { gzipSync, gunzipSync } from 'node:zlib';
import { createLife, advanceLife, validateLife } from '../src/simulation/engine.mjs';
import { migrateSurvival } from '../src/simulation/survival.mjs';
import { readLifeSnapshot, writeLifeSnapshot, snapshotPath } from './life-snapshot.mjs';
import { shardArchiveLedger } from './archive-ledger.mjs';
import { packArchiveFields, unpackArchiveFields } from '../src/simulation/archive-fields.mjs';
import { archiveRange, compactReplay } from '../src/simulation/replay.mjs';

const readJSON = async (path) => JSON.parse(await readFile(path, 'utf8'));
async function atomicJSON(path, value) {
  const temp = path + '.tmp';
  await writeFile(temp, JSON.stringify(value) + '\n');
  await rename(temp, path);
}
export async function tickLife({
  now = Date.now(),
  root = 'public',
  maxAdvanceMs = 6 * 3600000,
} = {}) {
  const world = await readJSON(root + '/world.json');
  let roster = [];
  try {
    roster = await readJSON(root + '/roster.json');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  let state;
  try {
    state = await readLifeSnapshot(root);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    state = createLife(world, { at: now, roster });
  }
  // Explicit migration: old world/roster/plans and all existing reward evidence stay untouched.
  const before = Date.parse(state.updatedAt);
  if (now < before) throw Error('Worker clock moved backwards');
  const target = Math.min(now, before + maxAdvanceMs);
  const result = advanceLife(state, target);
  if (!state.survival && result.reached)
    migrateSurvival(state, { at: Date.parse(state.updatedAt), roster });
  validateLife(state);
  // Continue at the last authoritative timestamp. Hourly parts bound the
  // amount of history read per tick; legacy daily archives are never rewritten.
  const end = Date.parse(state.updatedAt);
  const hour = 3600000;
  const ranges = [];
  for (let from = before; from < end;) {
    const bucket = Math.floor(from / hour) * hour;
    const to = Math.min(end, bucket + hour);
    ranges.push({ from, to, bucket });
    from = to;
  }
  await mkdir(root + '/life/history', { recursive: true });
  let index;
  try {
    index = await readJSON(root + '/life/index.json');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    index = { schemaVersion: 1, days: [] };
  }
  const ledgerChunks = ranges.length ? await shardArchiveLedger(root, state.ledger) : null;
  for (const { from, to, bucket } of ranges) {
    const stamp = new Date(bucket).toISOString().slice(0, 13);
    const day = stamp.slice(0, 10);
    const relative = 'life/history/' + stamp + '.json.gz';
    const path = root + '/' + relative;
    const fresh = archiveRange(state, from, to);
    if (!fresh) throw Error('Missing replay checkpoint for ' + stamp);
    let saved;
    try {
      saved = unpackArchiveFields(JSON.parse(gunzipSync(await readFile(path)).toString('utf8')));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    // Each day's first checkpoint is immutable; append only newly completed records.
    if (saved) {
      fresh.replayStartsAt = saved.replayStartsAt;
      fresh.replayActors = saved.replayActors;
      fresh.replayResources = saved.replayResources;
      fresh.logs = [...new Map([...fresh.logs, ...saved.logs].map((r) => [r.id, r])).values()].sort(
        (a, b) =>
          Date.parse(a.endsAt) - Date.parse(b.endsAt) ||
          (a.order || 0) - (b.order || 0) ||
          a.id.localeCompare(b.id),
      );
    }
    const { ledger, ...archive } = fresh;
    await writeFile(path + '.tmp', gzipSync(JSON.stringify(packArchiveFields({ ...archive, ledgerChunks })), { level: 6 }));
    await rename(path + '.tmp', path);
    const entry = {
      day,
      path: relative,
      encoding: 'gzip',
      startsAt: fresh.replayStartsAt,
      endsAt: fresh.updatedAt,
      actions: fresh.logs.length,
    };
    index.days = [...index.days.filter((d) => d.path !== relative), entry].sort((a, b) =>
      b.endsAt.localeCompare(a.endsAt) || b.startsAt.localeCompare(a.startsAt),
    );
  }
  compactReplay(state, { maxLogs: 1200 });
  // The original life.json is kept unchanged as a pre-migration backup.
  await writeLifeSnapshot(root, state);
  index.snapshot = { path: snapshotPath, encoding: 'gzip', updatedAt: state.updatedAt };
  await atomicJSON(root + '/life/index.json', index);
  return {
    ...result,
    completed: state.completed,
    actors: state.actors.length,
    backlog: Date.parse(state.updatedAt) < now,
    advancedMs: end - before,
    startedAt: state.startedAt,
  };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [target, root] = process.argv.slice(2);
  const now = target === undefined ? Date.now() : Number(target);
  if (!Number.isSafeInteger(now) || now < 0) throw Error('Invalid worker target time');
  console.log(JSON.stringify(await tickLife({ now, ...(root ? { root } : {}) })));
}
