import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';
import { readArchive, writeArchive } from './life-archive.mjs';

test('streamed archives preserve legacy JSON and Unicode across chunks', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'life-archive-'));
  try {
    const path = join(dir, 'day.gz');
    const data = { replayStartsAt: '2026-12-09', replayActors: [{ id: 'a' }], logs: Array.from({length: 3000}, (_, i) => ({ id: String(i), text: '한글😀"\\{}[]'.repeat(30), nested: [null, true, -1.5] })), updatedAt: 'end' };
    await writeFile(path, gzipSync(JSON.stringify(data)));
    assert.deepEqual(await readArchive(path), data);
    await writeArchive(path, data);
    assert.deepEqual(JSON.parse(gunzipSync(await readFile(path)).toString()), data);
    await writeFile(path, gzipSync('{"logs":['));
    await assert.rejects(readArchive(path));
    await writeFile(path, gzipSync('{"logs":[]}').subarray(0, 12));
    await assert.rejects(readArchive(path));
  } finally { await rm(dir, { recursive: true, force: true }); }
});
