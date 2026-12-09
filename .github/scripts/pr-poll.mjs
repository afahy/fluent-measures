import { digest } from './pr-state.mjs';

const ACTIONABLE = new Set(['needs-agent', 'ready', 'merged', 'closed']);

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export async function pollStatuses(
  { wait, timeout, interval },
  { check, finish, now = Date.now, sleep: pauseFor = sleep }
) {
  const deadline = now() + timeout * 60 * 1000;
  const started = now();

  const poll = async ending => {
    for (let failures = 1; ; failures++) {
      try {
        return await check();
      } catch (error) {
        const { retryable, retryAt } = /** @type {import('./pr-state.d.mts').ClientError} */ (
          error
        );
        if (!wait || !retryable || failures >= 5) throw error;
        const pause = Math.max((retryAt ?? 0) - now(), interval * 1000);
        if (now() + pause > deadline) ending(error);
        await pauseFor(pause);
      }
    }
  };

  let latest = await poll(error => {
    throw error;
  });
  if (!wait || latest.some(s => ACTIONABLE.has(s.state))) finish(latest);
  const before = new Map(latest.map(s => [s.pr, digest(s)]));
  const unchanged = error => {
    if (!error) finish(latest, `Nothing changed in ${timeout} min.`);
    const minutes = Math.round((now() - started) / 60000);
    const { message } = /** @type {Error} */ (error);
    const why = `The next try would come after --timeout: ${message}`;
    finish(latest, `Nothing changed in ${minutes} min. ${why}`);
  };
  while (now() < deadline) {
    await pauseFor(Math.min(interval * 1000, deadline - now()));
    latest = await poll(unchanged);
    const changed = latest.filter(s => s.state !== 'waiting' && digest(s) !== before.get(s.pr));
    if (changed.length > 0) {
      const minutes = Math.round((now() - started) / 60000);
      const which = changed.map(s => `#${s.pr} is now ${s.state}`).join(', ');
      finish(latest, `After ${minutes} min: ${which}.`);
    }
  }
  unchanged();
}
