import { monitorEventLoopDelay } from 'node:perf_hooks';
import { afterEach, beforeEach } from 'vitest';
import { openSessions, reportStalledPage } from './helpers';

/**
 * For every failed browser test: the state of each open page (console errors, open and failed requests, how long the
 * page was frozen), how long this test program itself was frozen, and a Playwright trace. Files are written only when
 * the runner keeps its folder (E2E_KEEP_LOG=1). Nothing here changes a limit or a result.
 */
const delay = monitorEventLoopDelay({ resolution: 20 }); delay.enable();
let started = Date.now();
beforeEach(() => { started = Date.now(); delay.reset(); });
afterEach(async ({ task }) => {
  if (task.result?.state !== 'fail') return;
  console.error(`[e2e failure] ${JSON.stringify({ test: task.name, testProgramFrozenMs: Math.round(delay.max / 1e6) })}`);
  let n = 0;
  for (const s of openSessions()) {
    const label = `failed-${task.name.replace(/[^a-z0-9]+/gi, '-').slice(0, 60)}-${++n}`;
    await Promise.race([reportStalledPage(s, label, started), new Promise(resolve => setTimeout(resolve, 15_000))]);
    if (process.env.E2E_DUMP_DIR) await Promise.race([s.context.tracing.stop({ path: `${process.env.E2E_DUMP_DIR}/${label}.zip` }).catch(() => undefined), new Promise(resolve => setTimeout(resolve, 15_000))]);
  }
});
