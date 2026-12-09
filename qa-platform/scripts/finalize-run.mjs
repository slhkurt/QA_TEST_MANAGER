import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { supabaseRequest } from './supabase-rest.mjs';

const context = JSON.parse(readFileSync(resolve(process.env.GITHUB_WORKSPACE || process.cwd(), 'test-results/run-context.json'), 'utf8'));
const buildResult = process.env.QA_BUILD_RESULT || 'failure';
const deviceResult = process.env.QA_DEVICE_RESULT || 'failure';
const events = await supabaseRequest(`qa_test_events?select=status&run_id=eq.${encodeURIComponent(context.run_id)}`);
const passed = events.filter(x => x.status === 'passed').length;
const failed = events.filter(x => x.status === 'failed').length;
const status = buildResult === 'success' && deviceResult === 'success' && failed === 0 ? 'passed' : 'failed';
await supabaseRequest(`qa_test_runs?run_id=eq.${encodeURIComponent(context.run_id)}`, {
  method: 'PATCH',
  prefer: 'return=minimal',
  body: {
    status,
    completed_at: new Date().toISOString(),
    summary: {
      build_result: buildResult,
      device_matrix_result: deviceResult,
      device_events_passed: passed,
      device_events_failed: failed,
      event_count: events.length
    }
  }
});
console.log(`QA run finalized: ${context.run_id}; status=${status}; devices passed=${passed}, failed=${failed}`);
if (status !== 'passed') process.exitCode = 1;
