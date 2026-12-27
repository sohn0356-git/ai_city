import test from 'node:test';
import assert from 'node:assert/strict';
import { catchupLife } from './catchup-life.mjs';

const hour = 3600000, now = Date.parse('2026-12-27T12:00:00Z');
const report = (time, hours) => ({
  updatedAt: new Date(time).toISOString(), advancedMs: hours * hour, backlog: time < now,
});
test('catch-up uses at most two sequential bounded passes with a fixed target', async () => {
  const events = [], answers = [report(now - 10 * hour, 6), report(now - 4 * hour, 6)];
  const r = await catchupLife({
    now, root: 'isolated',
    runTick: async (target, root) => { events.push(['tick', target, root]); return answers.shift(); },
    validate: async root => events.push(['validate', root]),
  });
  assert.deepEqual(events, [['tick', now, 'isolated'], ['validate', 'isolated'], ['tick', now, 'isolated'], ['validate', 'isolated']]);
  assert.equal(r.length, 2);
  assert.equal(r[1].backlog, true);
});
test('caught-up pass stops; never rewrites a second time', async () => {
  let calls = 0;
  const r = await catchupLife({ now, runTick: () => { calls++; return report(now, 0.25); }, validate: () => {} });
  assert.equal(calls, 1); assert.equal(r.length, 1); assert.equal(r[0].backlog, false);
});
test('a failed validation prevents the next pass and publication', async () => {
  let calls = 0;
  await assert.rejects(catchupLife({ now, runTick: () => { calls++; return report(now - hour, 6); }, validate: () => { throw Error('size guard'); } }), /size guard/);
  assert.equal(calls, 1);
});
test('invalid, non-progressing and discontinuous passes fail instead of skipping history', async () => {
  for (const bad of [report(now - hour, 0), report(now - hour, 7), report(now + hour, 1)]) {
    await assert.rejects(catchupLife({ now, runTick: () => bad, validate: () => {} }), /Invalid/);
  }
  const reports = [report(now - 12 * hour, 6), report(now - 2 * hour, 6)];
  await assert.rejects(catchupLife({ now, runTick: () => reports.shift(), validate: () => {} }), /contiguous/);
});
