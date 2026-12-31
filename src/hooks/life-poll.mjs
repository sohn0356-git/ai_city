import { readGzipJSON } from '../simulation/archive-client.mjs';

export const emptyLife = () => ({ life: null, history: [], snapshot: null });

// Poll only the small public index after a snapshot has been validated.
// A skipped poll retains the exact world object so its projected frame is reusable.
export async function loadLife(base, previous, { signal, force = false, fetcher = fetch } = {}) {
  const options = { cache: 'no-store', signal };
  const check = () => signal?.throwIfAborted();
  const indexResponse = await fetcher(base + 'life/index.json', options);
  if (!indexResponse.ok && indexResponse.status !== 404) throw Error('Life index unavailable');
  const index = indexResponse.ok ? await indexResponse.json() : {};
  check();
  const snapshot = index.snapshot || null;
  const days = index.days || [];
  if (!Array.isArray(days)) throw Error('Invalid life index history');
  if (snapshot && (snapshot.path !== 'life/current.json.gz' || snapshot.encoding !== 'gzip' ||
      !Number.isFinite(Date.parse(snapshot.updatedAt)))) throw Error('Invalid life snapshot reference');
  if (previous.snapshot && (!snapshot || Date.parse(snapshot.updatedAt) < Date.parse(previous.snapshot.updatedAt)))
    throw Error('Older life index');
  const history = JSON.stringify(days) === JSON.stringify(previous.history) ? previous.history : days;
  const same = Boolean(previous.life && previous.snapshot && snapshot &&
      snapshot.updatedAt === previous.snapshot.updatedAt &&
      snapshot.path === previous.snapshot.path && snapshot.encoding === previous.snapshot.encoding);
  if (same && !force) {
    return history === previous.history ? previous : { ...previous, history };
  }
  const response = await fetcher(base + (snapshot?.path || 'life.json'), options);
  if (response.status === 404 && !snapshot && !previous.life) return previous;
  if (!response.ok) throw Error('Life unavailable');
  const value = snapshot ? await readGzipJSON(response) : await response.json();
  check();
  if (
    value.schemaVersion !== 1 || !Array.isArray(value.actors) || value.actors.length > 100 ||
    !Array.isArray(value.logs) || !value.replayActors || !Number.isFinite(Date.parse(value.updatedAt)) ||
    (snapshot && snapshot.updatedAt !== value.updatedAt)
  ) throw Error('Invalid life snapshot');
  if (previous.life && Date.parse(value.updatedAt) < Date.parse(previous.life.updatedAt))
    throw Error('Older life snapshot');
  const life = previous.life && previous.life.updatedAt === value.updatedAt ? previous.life : value;
  if (same && life === previous.life && history === previous.history) return previous;
  return { life, history, snapshot };
}
