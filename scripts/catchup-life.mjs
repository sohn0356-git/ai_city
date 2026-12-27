import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const script = (name) => fileURLToPath(new URL(name, import.meta.url));

// Keep the established six-hour/action and archive limits unchanged for each
// pass. Separate child processes free the previous replay buffer before the
// next pass. Only the existing workflow saves/pushes/publishes, once.
export async function catchupLife({
  now = Date.now(),
  root = 'public',
  runTick = (target, dir) => JSON.parse(execFileSync(process.execPath,
    [script('./tick-life.mjs'), String(target), dir], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] })),
  validate = (dir) => execFileSync(process.execPath, [script('./check-life.mjs'), dir], { stdio: 'inherit' }),
} = {}) {
  if (!Number.isSafeInteger(now) || now < 0) throw Error('Invalid catch-up target');
  const results = [];
  // Fixed target for both passes; never chase a moving wall clock.
  for (let pass = 0; pass < 2; pass++) {
    const report = await runTick(now, root);
    if (!report || typeof report.backlog !== 'boolean' ||
        !Number.isFinite(report.advancedMs) || report.advancedMs < 0 ||
        report.advancedMs > 6 * 3600000 ||
        !Number.isFinite(Date.parse(report.updatedAt)) ||
        Date.parse(report.updatedAt) > now ||
        report.backlog !== (Date.parse(report.updatedAt) < now) ||
        (report.backlog && report.advancedMs === 0)) {
      throw Error('Invalid or non-progressing catch-up pass');
    }
    if (results.length && Date.parse(report.updatedAt) - Date.parse(results.at(-1).updatedAt) !== report.advancedMs)
      throw Error('Catch-up passes are not contiguous');
    await validate(root);
    results.push(report);
    if (!report.backlog) break;
  }
  return results;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [target, root] = process.argv.slice(2);
  console.log(JSON.stringify(await catchupLife({
    ...(target === undefined ? {} : { now: Number(target) }),
    ...(root ? { root } : {}),
  })));
}
