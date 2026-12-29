import { lifeWorld, projectLife } from './replay.mjs';

// Single-entry, per-mounted observer. Inputs are immutable published snapshots.
// A new snapshot, base world, replay selection or simulation time invalidates
// the cache; no saved records are changed and old frames aren't retained.
export function createObservationFrameSelector({ project = projectLife, toWorld = lifeWorld } = {}) {
  let previous;
  return (base, source, at, replay = false) => {
    if (!base || !source || !Number.isFinite(at)) {
      previous = undefined;
      return null;
    }
    if (previous && previous.base === base && previous.source === source &&
        previous.at === at && previous.replay === replay) return previous.value;
    const value = replay
      ? { world: toWorld(base, source, at, { replay: true }), at }
      : (() => {
          const preview = project(source, at);
          const snapshot = { ...preview.state, logs: source.logs };
          return { ...preview, world: {
            ...toWorld(base, snapshot, preview.at), lastUpdated: source.updatedAt,
          }};
        })();
    previous = { base, source, at, replay, value };
    return value;
  };
}
