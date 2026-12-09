import { randomUUID } from 'node:crypto';
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { supabaseRequest } from './supabase-rest.mjs';

const appSlug = process.env.QA_APP_SLUG || 'niyet';
const suiteKey = process.env.QA_SUITE_KEY || 'android-smoke';
const eventName = process.env.GITHUB_EVENT_NAME || 'workflow_dispatch';
const triggerSource = ({ workflow_dispatch: 'manual', schedule: 'schedule', push: 'push', pull_request: 'pull_request' })[eventName] || 'api';
const runId = randomUUID();
const context = {
  run_id: runId,
  app_slug: appSlug,
  suite_key: suiteKey,
  workflow_run_id: Number(process.env.GITHUB_RUN_ID || 0) || null,
  commit_sha: process.env.GITHUB_SHA || null
};
await supabaseRequest('qa_test_runs', {
  method: 'POST',
  prefer: 'return=minimal',
  body: {
    ...context,
    status: 'running',
    trigger_source: triggerSource,
    started_at: new Date().toISOString()
  }
});
const out = resolve(process.env.GITHUB_WORKSPACE || process.cwd(), 'test-results');
mkdirSync(out, { recursive: true });
writeFileSync(resolve(out, 'run-context.json'), JSON.stringify(context, null, 2));
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, 'created=true\n');
console.log('QA run registered: ' + runId + ' (' + appSlug + ').');
