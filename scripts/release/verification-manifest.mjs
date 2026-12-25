/** The record of a verification run. Pure functions, so that recovery after an interruption can be tested. */
export const STATES = ['PASSED', 'FAILED', 'BLOCKED', 'RUNNING', 'INCOMPLETE', 'PENDING'];

/** Exit codes Windows gives to programs it ends itself: at sign-out or shutdown, on Ctrl+C, and when a session closes. */
const ENDED_BY_WINDOWS = [0xC000026B, 0xC000013A, 0x40010004];
/**
 * What the end of a suite means. A program that was ended from outside (shutdown, Ctrl+C, a signal) has proved nothing:
 * it is INCOMPLETE, not FAILED, and runs again. A test runner reports the end of its workers with exit code 1, so the
 * log is asked too. Every other exit code than 0 is a failure.
 */
export function outcome(code, signal, log = '') {
  if (code === 0) return 'PASSED';
  if (signal || code === null || ENDED_BY_WINDOWS.includes(code >>> 0)) return 'INCOMPLETE';
  return ENDED_BY_WINDOWS.some(c => log.includes(`exited unexpectedly with exit code ${c}`)) ? 'INCOMPLETE' : 'FAILED';
}
/** The test counts of a log, or null when the suite has no single tests. A skipped test is never counted as passed. */
export function testCounts(log) {
  const lines = log.replace(/\x1b\[[0-9;]*m/g, '').split('\n').filter(l => /^\s+Tests\s+\d/.test(l));
  if (!lines.length) return null;
  const sum = word => lines.reduce((n, l) => n + Number(new RegExp('(\\d+) ' + word).exec(l)?.[1] ?? 0), 0);
  return { passed: sum('passed'), failed: sum('failed'), skipped: sum('skipped') };
}

/**
 * Prepares the record for a (new or resumed) run. Results count for one commit and one environment only: after a
 * change of code every earlier result moves to `history`. A suite that was running when the computer stopped has no
 * result: it is marked INCOMPLETE and runs again. A FAILED suite stays failed until someone asks for it by name.
 * A suite that judges the evidence of others (`judges`) runs again whenever one of them does: its old answer is about
 * evidence that is no longer all there is.
 */
export function resume(record, { commit, environment, suites, only = [], now }) {
  const unknown = only.filter(name => !suites.some(s => s.name === name));
  if (unknown.length) throw new Error('unknown suite: ' + unknown.join(', '));
  const same = record?.commit === commit;
  const history = [...(record?.history ?? [])];
  if (record && !same) history.push({ commit: record.commit, endedBecause: 'the code changed', at: now, suites: record.suites });
  const kept = same ? { ...record.suites } : {};
  const result = {};
  const starts = new Set(), repeats = ({ name, command, judges = [] }) => {
    const before = kept[name];
    return !before || only.includes(name) || ['RUNNING', 'INCOMPLETE', 'BLOCKED', 'PENDING'].includes(before.status) || before.command !== command || judges.some(j => starts.has(j) && kept[j]);
  };
  for (const suite of suites) if (repeats(suite)) starts.add(suite.name);
  for (const { name, command } of suites) {
    const before = kept[name];
    if (!before) { result[name] = { status: 'PENDING', command, attempts: [] }; continue; }
    if (!starts.has(name)) { result[name] = before; continue; }
    const { attempts = [], ...last } = before;
    // Earlier attempts are never lost, so a second run cannot hide a failed first one.
    const earlier = before.status === 'PENDING' ? attempts : [...attempts, { ...last, status: before.status === 'RUNNING' ? 'INCOMPLETE' : before.status }];
    result[name] = { status: 'PENDING', command, attempts: earlier };
  }
  return { commit, environment, startedAt: same ? record.startedAt : now, resumedAt: same ? [...(record.resumedAt ?? []), now] : [], suites: result, history };
}
/** The suites asked for by name, with every suite that already judged their evidence. */
export const asked = (record, suites, only) => [...only, ...suites.filter(s => !only.includes(s.name) && (s.judges ?? []).some(j => only.includes(j)) && record.suites[s.name].attempts.length).map(s => s.name)];
export const todo = record => Object.keys(record.suites).filter(name => record.suites[name].status === 'PENDING');
export function verdict(record) {
  const all = Object.values(record.suites), count = state => all.filter(s => s.status === state).length;
  const tests = word => all.reduce((n, s) => n + (s.tests?.[word] ?? 0), 0);
  return { passed: count('PASSED'), failed: count('FAILED'), blocked: count('BLOCKED'), unfinished: all.length - count('PASSED') - count('FAILED') - count('BLOCKED'),
    testsPassed: tests('passed'), testsFailed: tests('failed'), testsSkipped: tests('skipped'),
    failedBefore: all.filter(s => s.status === 'PASSED' && s.attempts.some(a => a.status === 'FAILED')).length, complete: all.length > 0 && count('PASSED') === all.length };
}
