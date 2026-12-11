export function isHealthyRun(run) {
  return Boolean(run) && (run.status !== 'completed' || run.conclusion === 'success');
}

export function isAllAppRun(run) {
  return String(run?.display_title || '').trim().toLowerCase().endsWith('all');
}

export function shouldDispatchDailyBackup({ scheduledRuns = [], dispatchRuns = [], pushRuns = [] }) {
  const scheduledHealthy = scheduledRuns.some(isHealthyRun);
  const allAppRunAlreadyStarted = [...dispatchRuns, ...pushRuns].some(
    run => isAllAppRun(run) && isHealthyRun(run)
  );
  return !scheduledHealthy && !allAppRunAlreadyStarted;
}
