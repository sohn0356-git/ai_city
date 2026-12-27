import { readdir, stat } from 'node:fs/promises';
import { readLifeSnapshot } from './life-snapshot.mjs';
import { validateLife } from '../src/simulation/engine.mjs';
const root = process.argv[2] || 'public';
try {
  const life = await readLifeSnapshot(root);
  validateLife(life);
  console.log(
    `Living world valid: ${life.actors.length} residents, ${life.completed} completed actions`,
  );
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  console.log('Living world not initialized yet; legacy world remains available');
}

// Fail before saving or publishing an oversized Pages artifact; archive files
// are never pruned automatically. Reserve room for built assets.
async function publicBytes(dir) {
  let size = 0;
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = dir + '/' + entry.name;
    if (entry.isDirectory()) size += await publicBytes(path);
    else if (entry.isFile()) {
      const bytes = (await stat(path)).size;
      if (bytes >= 95_000_000) throw Error('Public file approaching GitHub 100 MB limit: ' + path);
      size += bytes;
    }
  }
  return size;
}
const bytes = await publicBytes(root);
console.log('Public data size: ' + Math.round(bytes / 1_000_000) + ' MB');
if (bytes >= 900_000_000) throw Error('Public data approaching GitHub Pages 1 GB limit; retain history and optimize before advancing');
