import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { readLifeSnapshot } from './life-snapshot.mjs';

const actionGroups = Object.freeze({
  work: 'work', buy_food: 'work', social: 'social',
  move: 'move', eat: 'rest', rest: 'rest', treat: 'rest',
  prepare: 'adventure', search: 'adventure', fight: 'adventure', explore: 'adventure',
});

export function makePublicSummary(life, index) {
  if (!index?.snapshot || index.snapshot.updatedAt !== life?.updatedAt ||
      !Number.isFinite(Date.parse(life.updatedAt)) || !Array.isArray(life.actors) ||
      life.actors.length > 100 || !Number.isSafeInteger(life.completed) || life.completed < 0)
    throw Error('Public summary requires the exact indexed living-world snapshot');
  const activity = { work: 0, social: 0, move: 0, rest: 0, adventure: 0, waiting: 0 };
  for (const actor of life.actors) {
    const type = actor.active?.type;
    const group = Object.hasOwn(actionGroups, type) ? actionGroups[type] : 'waiting';
    activity[group]++;
  }
  // Strict allowlist. No resident IDs, accounts, memories, relationships, or ledgers.
  return { schemaVersion: 1, updatedAt: life.updatedAt,
    residents: life.actors.length, completed: life.completed, activity };
}

export async function publishPublicSummary(root = 'public', out = 'dist') {
  const index = JSON.parse(await readFile(root + '/life/index.json', 'utf8'));
  const life = await readLifeSnapshot(root);
  const summary = makePublicSummary(life, index);
  await mkdir(out + '/life', { recursive: true });
  await writeFile(out + '/life/public-summary.json', JSON.stringify(summary) + '\n');
  return summary;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const summary = await publishPublicSummary();
  console.log('Public summary generated for', summary.updatedAt, summary.residents, 'residents');
}
