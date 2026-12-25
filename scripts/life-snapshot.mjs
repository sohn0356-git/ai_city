import { readFile, mkdir, writeFile, rename } from 'node:fs/promises';
import { gzipSync, gunzipSync } from 'node:zlib';

export const snapshotPath = 'life/current.json.gz';

export async function readLifeSnapshot(root) {
  let bytes;
  try {
    bytes = await readFile(root + '/' + snapshotPath);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return JSON.parse(await readFile(root + '/life.json', 'utf8'));
  }
  // A corrupt new snapshot is an error, never a reason to roll back to a stale state.
  return JSON.parse(gunzipSync(bytes).toString('utf8'));
}

export async function writeLifeSnapshot(root, state) {
  await mkdir(root + '/life', { recursive: true });
  const path = root + '/' + snapshotPath;
  await writeFile(path + '.tmp', gzipSync(JSON.stringify(state), { level: 6 }));
  await rename(path + '.tmp', path);
}
