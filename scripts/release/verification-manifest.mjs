/** The record of a verification run. Pure functions, so that recovery after an interruption can be tested. */
export const STATES = ['PASSED', 'FAILED', 'RUNNING', 'INCOMPLETE', 'PENDING'];

/**
 * Prepares the record for a (new or resumed) run. Results count for one commit and one environment only: after a
 * change of code every earlier result moves to `history`. A suite that was running when the computer stopped has no
 * result: it is marked INCOMPLETE and runs again. A FAILED suite stays failed until someone asks for it by name.
 */
export function resume(record, { commit, environment, suites, only = [], now }) {
  const unknown = only.filter(name => !suites.some(s => s.name === name));
  if (unknown.length) throw new Error('unknown suite: ' + unknown.join(', '));
  const same = record?.commit === commit;
  const history = [...(record?.history ?? [])];
  if (record && !same) history.push({ commit: record.commit, endedBecause: 'the code changed', at: now, suites: record.suites });
  const kept = same ? { ...record.suites } : {};
  const result = {};
  for (const { name, command } of suites) {
    const before = kept[name];
    if (!before) { result[name] = { status: 'PENDING', command, attempts: [] }; continue; }
    const again = only.includes(name) || before.status === 'RUNNING' || before.status === 'INCOMPLETE' || before.command !== command;
    if (!again) { result[name] = before; continue; }
    const { attempts = [], ...last } = before;
    // Earlier attempts are never lost, so a second run cannot hide a failed first one.
    const earlier = before.status === 'PENDING' ? attempts : [...attempts, { ...last, status: before.status === 'RUNNING' ? 'INCOMPLETE' : before.status }];
    result[name] = { status: 'PENDING', command, attempts: earlier };
  }
  return { commit, environment, startedAt: same ? record.startedAt : now, resumedAt: same ? [...(record.resumedAt ?? []), now] : [], suites: result, history };
}
export const todo = record => Object.keys(record.suites).filter(name => record.suites[name].status === 'PENDING');
export function verdict(record) {
  const all = Object.values(record.suites), count = state => all.filter(s => s.status === state).length;
  return { passed: count('PASSED'), failed: count('FAILED'), unfinished: all.length - count('PASSED') - count('FAILED'),
    failedBefore: all.filter(s => s.status === 'PASSED' && s.attempts.some(a => a.status === 'FAILED')).length, complete: all.length > 0 && count('PASSED') === all.length };
}
