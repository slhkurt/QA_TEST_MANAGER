import { appendFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { supabaseRequest } from './supabase-rest.mjs';

const runId = process.env.QA_RUN_ID || '';
const appSlug = process.env.QA_APP_SLUG || '';
const expected = Number(process.env.QA_EXPECTED_DEVICE_COUNT || 12);
if (!runId || !appSlug || !Number.isInteger(expected) || expected < 1) {
  throw new Error('QA_RUN_ID, QA_APP_SLUG and a valid QA_EXPECTED_DEVICE_COUNT are required.');
}
const registry = JSON.parse(readFileSync(resolve(process.cwd(), 'qa-platform/registry.json'), 'utf8'));
const appConfig = registry.apps.find(app => app.slug === appSlug);
if (!appConfig?.authentication?.provider) throw new Error(`Authentication metadata is missing for ${appSlug}.`);
const supabaseAuthLinkageApplicable = appConfig.authentication.accountPoolAuthLinkage === true;
const priorRuns = await supabaseRequest(
  `qa_test_runs?select=summary&run_id=eq.${encodeURIComponent(runId)}`
);
const priorSummary = Array.isArray(priorRuns) && priorRuns[0]?.summary && typeof priorRuns[0].summary === 'object'
  ? priorRuns[0].summary
  : {};
const buildResult = process.env.QA_BUILD_RESULT || 'failure';
const deviceResult = process.env.QA_DEVICE_RESULT || 'failure';
const events = await supabaseRequest(
  `qa_test_events?select=status,profile_key,details&run_id=eq.${encodeURIComponent(runId)}`
);
const passedEvents = events.filter(event => event.status === 'passed');
const failed = events.filter(event => event.status === 'failed').length;
const passedProfiles = new Set(passedEvents.map(event => event.profile_key).filter(Boolean));
const passed = passedProfiles.size;
const failedDevices = events.filter(event => event.status === 'failed').map(event => event.details?.device_name || event.profile_key || 'unknown');
const passedDevices = passedEvents.map(event => event.details?.device_name || event.profile_key || 'unknown');
const accountSlotsResolved = events.filter(event => event.details?.account_slot_resolved === true).length;
const mailboxesVerified = events.filter(event => event.details?.mailbox_status === 'verified').length;
const googleAccountsVerified = events.filter(event => event.details?.google_account_status === 'verified').length;
const supabaseAuthUsersLinked = events.filter(event => event.details?.supabase_auth_user_linked === true).length;
const authenticationTestsPassed = events.filter(event => event.details?.authentication_test_status === 'passed').length;
const missing = Math.max(0, expected - passed);
const status = buildResult === 'success' && deviceResult === 'success' &&
  failed === 0 && passed === expected && events.length === expected ? 'passed' : 'failed';
const summary = {
  ...priorSummary,
  build_result: buildResult,
  device_matrix_result: deviceResult,
  device_events_expected: expected,
  device_events_passed: passed,
  device_events_failed: failed,
  device_events_missing: missing,
  device_event_count: events.length,
  passed_devices: passedDevices,
  failed_devices: failedDevices,
  authentication_verified: authenticationTestsPassed === expected,
  authentication_tested: authenticationTestsPassed,
  account_readiness: {
    account_slots_resolved: accountSlotsResolved,
    mailboxes_verified: mailboxesVerified,
    google_accounts_verified: googleAccountsVerified,
    supabase_auth_user_linkage_applicable: supabaseAuthLinkageApplicable,
    supabase_auth_users_linked: supabaseAuthUsersLinked,
    authentication_tests_passed: authenticationTestsPassed
  },
  reconciliation_reason: status === 'passed'
    ? 'Build and all expected Android launcher smoke tests passed.'
    : 'Build or device matrix failed, or complete expected device coverage was not recorded.'
};
await supabaseRequest(`qa_test_runs?run_id=eq.${encodeURIComponent(runId)}`, {
  method: 'PATCH',
  prefer: 'return=minimal',
  body: { status, completed_at: new Date().toISOString(), summary }
});
const report = [
  `## QA report — ${appSlug}`,
  `- Overall: **${status.toUpperCase()}**`,
  `- Build: ${buildResult}`,
  `- Device matrix: ${deviceResult}`,
  `- Devices passed: ${passed}/${expected}`,
  `- Failed events: ${failed}`,
  `- Missing devices: ${missing}`,
  `- Failed device names: ${failedDevices.length ? failedDevices.join(', ') : 'none'}`,
  `- Account slots resolved: ${accountSlotsResolved}/${expected}`,
  `- Verified mailboxes: ${mailboxesVerified}/${expected}`,
  `- Verified Google accounts: ${googleAccountsVerified}/${expected}`,
  `- Linked Supabase Auth users: ${supabaseAuthLinkageApplicable ? `${supabaseAuthUsersLinked}/${expected}` : 'not applicable to this app project'}`,
  `- Authentication tests passed: ${authenticationTestsPassed}/${expected}`,
  '- Account authentication: **not tested** unless explicitly verified by a separate auth test'
].join('\n');
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report + '\n');
console.log(report);
if (status !== 'passed') process.exitCode = 1;
