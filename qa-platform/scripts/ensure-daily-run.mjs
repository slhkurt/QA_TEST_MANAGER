import { shouldDispatchDailyBackup } from './daily-run-policy.mjs';

const repository = process.env.GITHUB_REPOSITORY || '';
const token = process.env.GITHUB_TOKEN || '';
const apiBase = (process.env.GITHUB_API_URL || 'https://api.github.com').replace(/\/$/, '');
const summaryPath = process.env.GITHUB_STEP_SUMMARY;

if (!repository.includes('/') || !token) {
  throw new Error('GITHUB_REPOSITORY and GITHUB_TOKEN are required for daily-run assurance.');
}

const now = new Date();
const localParts = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Istanbul', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
}).formatToParts(now);
const localHour = Number(localParts.find(part => part.type === 'hour')?.value);
const localMinute = Number(localParts.find(part => part.type === 'minute')?.value);
const localMinutes = localHour * 60 + localMinute;
const gateMinutes = 8 * 60 + 15;
if (localMinutes < gateMinutes) {
  console.log('Daily-run backup check skipped before 08:15 Europe/Istanbul.');
  process.exit(0);
}

const dateParts = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit'
}).formatToParts(now);
const today = `${dateParts.find(part => part.type === 'year')?.value}-${dateParts.find(part => part.type === 'month')?.value}-${dateParts.find(part => part.type === 'day')?.value}`;
const [owner, repo] = repository.split('/');
const headers = {
  authorization: `Bearer ${token}`,
  accept: 'application/vnd.github+json',
  'x-github-api-version': '2022-11-28'
};

async function getRuns(event) {
  const url = `${apiBase}/repos/${owner}/${repo}/actions/workflows/app-qa-orchestrator.yml/runs?event=${event}&per_page=100`;
  const response = await fetch(url, { headers });
  if (!response.ok) throw new Error(`GitHub Actions run lookup failed (${response.status}): ${await response.text()}`);
  const data = await response.json();
  return (data.workflow_runs || []).filter(run => run.created_at?.startsWith(today));
}

const scheduledRuns = await getRuns('schedule');
const dispatchRuns = await getRuns('workflow_dispatch');
const pushRuns = await getRuns('push');
const shouldDispatch = shouldDispatchDailyBackup({ scheduledRuns, dispatchRuns, pushRuns });

if (!shouldDispatch) {
  const reason = scheduledRuns.some(run => run.status !== 'completed' || run.conclusion === 'success')
    ? 'today’s scheduled run is active or successful'
    : 'an active or successful all-app push/manual/backup run already exists today';
  console.log(`Daily QA assurance: no backup needed; ${reason}.`);
  if (summaryPath) {
    const { appendFileSync } = await import('node:fs');
    appendFileSync(summaryPath, `## Daily QA assurance\n\nNo backup dispatch needed: ${reason}.\n`);
  }
  process.exit(0);
}

console.warn(`No active or successful scheduled QA run found for ${today}; dispatching the all-app backup.`);
const dispatchUrl = `${apiBase}/repos/${owner}/${repo}/actions/workflows/app-qa-orchestrator.yml/dispatches`;
const dispatch = await fetch(dispatchUrl, {
  method: 'POST',
  headers: { ...headers, 'content-type': 'application/json' },
  body: JSON.stringify({ ref: 'main', inputs: { app_slug: 'all' } })
});
if (!dispatch.ok) throw new Error(`Daily QA backup dispatch failed (${dispatch.status}): ${await dispatch.text()}`);
console.log('Daily QA backup dispatch accepted.');
if (summaryPath) {
  const { appendFileSync } = await import('node:fs');
  appendFileSync(summaryPath, `## Daily QA assurance\n\nNo scheduled run was found for ${today}; the all-app backup was dispatched.\n`);
}
