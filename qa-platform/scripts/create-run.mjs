import { randomUUID } from 'node:crypto';
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { supabaseRequest } from './supabase-rest.mjs';

const appSlug = process.env.QA_APP_SLUG || 'niyet';
const suiteKey = process.env.QA_SUITE_KEY || 'android-smoke';
const eventName = process.env.GITHUB_EVENT_NAME || 'workflow_dispatch';
const triggerSource = ({ workflow_dispatch: 'manual', schedule: 'schedule', push: 'push', pull_request: 'pull_request' })[eventName] || 'api';
const runId = randomUUID();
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
const context = {
  run_id: runId,
  app_slug: appSlug,
  suite_key: suiteKey,
  workflow_run_id: Number(process.env.GITHUB_RUN_ID || 0) || null,
  workflow_repository_full_name: process.env.GITHUB_REPOSITORY || 'slhkurt/QA_TEST_MANAGER',
  commit_sha: process.env.GITHUB_SHA || null,
  expected_device_count: expectedDeviceCount
};
await supabaseRequest('qa_test_runs', {
  method: 'POST',
  prefer: 'return=minimal',
  body: {
    run_id: runId,
    app_slug: appSlug,
    suite_key: suiteKey,
    workflow_run_id: context.workflow_run_id,
    commit_sha: context.commit_sha,
    status: 'running',
    trigger_source: triggerSource,
    started_at: new Date().toISOString(),
    summary: {
      expected_device_count: expectedDeviceCount,
      workflow_repository_full_name: context.workflow_repository_full_name
    }
  }
});
const out = resolve(process.env.GITHUB_WORKSPACE || process.cwd(), 'test-results');
mkdirSync(out, { recursive: true });
writeFileSync(resolve(out, 'run-context.json'), JSON.stringify(context, null, 2));
if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, `created=true\nrun_id=${runId}\nexpected_device_count=${expectedDeviceCount}\n`);
}
console.log(`QA run registered: ${runId} (${appSlug}); expected devices=${expectedDeviceCount}.`);
