import { createHash } from 'node:crypto';
import { mkdir, writeFile, rename, stat } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';

// Store immutable content-addressed chunks; identical historical ledger records
// are not copied into every hour's replay. Preserve order and every record.
export async function shardArchiveLedger(root, ledger, chunkSize = 2048) {
  const manifest = {};
  await mkdir(root + '/life/ledger', { recursive: true });
  async function shard(records) {
    if (!Array.isArray(records)) throw Error('Invalid ledger array');
    const chunks = [];
    for (let i = 0; i < records.length; i += chunkSize) {
      const json = JSON.stringify(records.slice(i, i + chunkSize));
      const hash = createHash('sha256').update(json).digest('hex');
      const path = 'life/ledger/' + hash + '.json.gz';
      try { await stat(root + '/' + path); }
      catch (error) {
        if (error.code !== 'ENOENT') throw error;
        await writeFile(root + '/' + path + '.tmp', gzipSync(json, { level: 6 }));
        await rename(root + '/' + path + '.tmp', root + '/' + path);
      }
      chunks.push(path);
    }
    return { chunks, count: records.length };
  }
  for (const [key, value] of Object.entries(ledger)) {
    if (Array.isArray(value)) manifest[key] = await shard(value);
    else if (key === 'economy') {
      manifest.economy = {};
      for (const [name, records] of Object.entries(value))
        manifest.economy[name] = Array.isArray(records) ? await shard(records) : { inline: records };
    } else manifest[key] = { inline: value };
  }
  return manifest;
}
