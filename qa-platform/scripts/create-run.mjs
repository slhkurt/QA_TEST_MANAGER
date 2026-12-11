import { randomUUID } from 'node:crypto';
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { supabaseRequest } from './supabase-rest.mjs';

const appSlug = process.env.QA_APP_SLUG || 'niyet';
const suiteKey = process.env.QA_SUITE_KEY || 'android-smoke';
const eventName = process.env.GITHUB_EVENT_NAME || 'workflow_dispatch';
const triggerSource = ({ workflow_dispatch: 'manual', schedule: 'schedule', push: 'push', pull_request: 'pull_request' })[eventName] || 'api';
const workflowRunId = Number(process.env.GITHUB_RUN_ID || 0) || null;
const workflowRunAttempt = Number(process.env.GITHUB_RUN_ATTEMPT || 1) || 1;
const suites = await supabaseRequest(
  `qa_test_suites?select=config,enabled&app_slug=eq.${encodeURIComponent(appSlug)}&suite_key=eq.${encodeURIComponent(suiteKey)}`
);
if (!Array.isArray(suites) || suites.length !== 1 || suites[0].enabled === false) {
  throw new Error(`Enabled QA suite not found for ${appSlug}/${suiteKey}; registry sync must succeed before run registration.`);
}
const expectedDeviceCount = Number(suites[0].config?.deviceCount || 12);
if (!Number.isInteger(expectedDeviceCount) || expectedDeviceCount < 1) {
  throw new Error(`Invalid deviceCount in QA suite configuration for ${appSlug}/${suiteKey}.`);
}
const workflowRepository = process.env.GITHUB_REPOSITORY || 'slhkurt/QA_TEST_MANAGER';
const commitSha = process.env.GITHUB_SHA || null;
const startedAt = new Date().toISOString();
let runId;
if (workflowRunId) {
  const candidates = await supabaseRequest(
    `qa_test_runs?select=run_id,summary&workflow_run_id=eq.${workflowRunId}&app_slug=eq.${encodeURIComponent(appSlug)}&suite_key=eq.${encodeURIComponent(suiteKey)}`
  );
  if (!Array.isArray(candidates)) throw new Error('Could not inspect prior QA runs for idempotent registration.');
  const existing = candidates.filter(run => run.summary?.workflow_repository_full_name === workflowRepository);
  if (existing.length > 1) {
    throw new Error(`Expected at most one existing QA run for ${workflowRepository} workflow ${workflowRunId} / ${appSlug} / ${suiteKey}.`);
  }
  if (existing.length === 1) {
    runId = existing[0].run_id;
    const priorSummary = existing[0].summary && typeof existing[0].summary === 'object' ? existing[0].summary : {};
    await supabaseRequest(`qa_test_runs?run_id=eq.${encodeURIComponent(runId)}`, {
      method: 'PATCH',
      prefer: 'return=minimal',
      body: {
        status: 'running',
        started_at: startedAt,
        completed_at: null,
        commit_sha: commitSha,
        trigger_source: triggerSource,
        summary: {
          ...priorSummary,
          expected_device_count: expectedDeviceCount,
          workflow_repository_full_name: workflowRepository,
          workflow_run_attempt: workflowRunAttempt,
          rerun: true
        }
      }
    });
    console.log(`Reusing QA run ${runId} for workflow retry attempt ${workflowRunAttempt}.`);
  }
}
if (!runId) {
  runId = randomUUID();
  await supabaseRequest('qa_test_runs', {
    method: 'POST',
    prefer: 'return=minimal',
    body: {
      run_id: runId,
      app_slug: appSlug,
      suite_key: suiteKey,
      workflow_run_id: workflowRunId,
      commit_sha: commitSha,
      status: 'running',
      trigger_source: triggerSource,
      started_at: startedAt,
      summary: {
        expected_device_count: expectedDeviceCount,
        workflow_repository_full_name: workflowRepository,
        workflow_run_attempt: workflowRunAttempt,
        rerun: false
      }
    }
  });
}
const context = {
  run_id: runId,
  app_slug: appSlug,
  suite_key: suiteKey,
  workflow_run_id: workflowRunId,
  workflow_run_attempt: workflowRunAttempt,
  workflow_repository_full_name: workflowRepository,
  commit_sha: commitSha,
  expected_device_count: expectedDeviceCount
};
const out = resolve(process.env.GITHUB_WORKSPACE || process.cwd(), 'test-results');
mkdirSync(out, { recursive: true });
writeFileSync(resolve(out, 'run-context.json'), JSON.stringify(context, null, 2));
if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, `created=true\nrun_id=${runId}\nexpected_device_count=${expectedDeviceCount}\n`);
}
console.log(`QA run registered: ${runId} (${appSlug}); expected devices=${expectedDeviceCount}.`);
