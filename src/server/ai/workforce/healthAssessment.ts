export function healthAssessment(p: Readonly<Record<string, unknown>>) {
  const count = (key: string) => {
    const value = p[key];
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
  };
  const probe = (value: unknown) => typeof value === 'boolean' ? value : null;
  const dbReady = probe(p.database_ready);
  const authReady = probe(p.auth_ready);
  const failedJobs = count('failed_jobs_count');
  const http5xx = count('http_5xx_count_1h');
  const age = count('queue_age_seconds');
  const previous = count('previous_queue_age_seconds');
  const growing = age !== null && previous !== null ? age > previous : null;
  const worker = probe(p.worker_ready);
  const depth = count('queue_depth');
  const completed = count('jobs_completed_since_previous');
  const progressReported = 'queue_depth' in p || 'jobs_completed_since_previous' in p;
  const stalled = depth !== null && completed !== null ? depth > 0 && completed === 0 : null;
  const incomplete = ('worker_ready' in p && worker === null) || (progressReported && stalled === null) || [dbReady, authReady, failedJobs, http5xx].includes(null) ||
    (('queue_age_seconds' in p || 'previous_queue_age_seconds' in p) && growing === null);
  const critical = worker === false || dbReady === false || authReady === false || (http5xx ?? 0) > 5;
  const degraded = stalled === true || critical || incomplete || (failedJobs ?? 0) > 0 || (http5xx ?? 0) > 0 || growing === true;
  const workerSummary = 'worker_ready' in p ? ', worker=' + (worker ?? 'unknown') : '';
  const progressSummary = progressReported
    ? ', queued=' + (depth ?? '?') + ', completed since previous=' + (completed ?? '?') + (stalled ? ' (no progress)' : '')
    : '';
  const summary = `DB=${dbReady ?? 'unknown'}, auth=${authReady ?? 'unknown'}, failed jobs=${failedJobs ?? 'unknown'}, 5xx (1h)=${http5xx ?? 'unknown'}, queue age (s)=${previous ?? '?'} to ${age ?? '?'}${growing ? ' (growing)' : ''}${workerSummary}${progressSummary}${incomplete ? ', incomplete telemetry' : ''}.`;
  return { dbReady, authReady, failedJobs, http5xx, critical, degraded, summary,
    trend: { worker_ready: worker, queue_depth: depth, jobs_completed_since_previous: completed,
      queue_stalled: stalled, queue_age_seconds: age, previous_queue_age_seconds: previous, queue_growing: growing, incomplete } };
}
