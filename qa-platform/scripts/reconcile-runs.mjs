import { supabaseRequest } from './supabase-rest.mjs';

const githubToken = process.env.GITHUB_TOKEN || '';
if (!githubToken) throw new Error('GITHUB_TOKEN is required.');
const apiBase = process.env.GITHUB_API_URL || 'https://api.github.com';
const workflowRepository = process.env.GITHUB_REPOSITORY || 'slhkurt/QA_TEST_MANAGER';

const [apps, suites, runs] = await Promise.all([
  supabaseRequest('app_registry?select=app_slug,repository_full_name,config'),
  supabaseRequest('qa_test_suites?select=app_slug,suite_key,config'),
  supabaseRequest('qa_test_runs?select=run_id,app_slug,suite_key,workflow_run_id,summary&status=eq.running')
]);

const appBySlug = new Map(apps.map(app => [app.app_slug, app]));
const suiteByKey = new Map(suites.map(suite => [appSuiteKey(suite.app_slug, suite.suite_key), suite]));
const headers = {
  Accept: 'application/vnd.github+json',
  Authorization: 'Bearer ' + githubToken,
  'X-GitHub-Api-Version': '2022-11-28'
};
let reconciled = 0;
let stillActive = 0;
let skipped = 0;

for (const run of runs) {
  const app = appBySlug.get(run.app_slug);
  if (!app?.repository_full_name || !run.workflow_run_id) {
    skipped++;
    continue;
  }

  const targetRepository = run.summary?.workflow_repository_full_name || app.repository_full_name || workflowRepository;
  const runUrl = `${apiBase}/repos/${targetRepository}/actions/runs/${run.workflow_run_id}`;
  let response = await fetch(runUrl, { headers });
  if (response.status === 404 || response.status === 403) {
    // App repositories are public; the central repository token may not be scoped to them.
    response = await fetch(runUrl, { headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' } });
  }
  if (response.status === 404 || response.status === 403) {
    console.log(`Skipped ${run.app_slug}/${run.workflow_run_id}: GitHub run is not readable (HTTP ${response.status}).`);
    skipped++;
    continue;
  }
  if (!response.ok) {
    console.warn(`GitHub status lookup failed for ${run.app_slug}/${run.workflow_run_id}: HTTP ${response.status}`);
    skipped++;
    continue;
  }

  const githubRun = await response.json();
  if (githubRun.status !== 'completed') {
    stillActive++;
    continue;
  }

  const events = await supabaseRequest(
    `qa_test_events?select=status,profile_key,details&run_id=eq.${encodeURIComponent(run.run_id)}`
  );
  const passedEvents = events.filter(event => event.status === 'passed');
  const passedProfiles = new Set(passedEvents.map(event => event.profile_key).filter(Boolean));
  const passed = passedProfiles.size;
  const failed = events.filter(event => event.status === 'failed').length;
  const failedDevices = events.filter(event => event.status === 'failed').map(event => event.details?.device_name || event.profile_key || 'unknown');
  const accountSlotsResolved = events.filter(event => event.details?.account_slot_resolved === true).length;
  const mailboxesVerified = events.filter(event => event.details?.mailbox_status === 'verified').length;
  const googleAccountsVerified = events.filter(event => event.details?.google_account_status === 'verified').length;
  const supabaseAuthUsersLinked = events.filter(event => event.details?.supabase_auth_user_linked === true).length;
  const supabaseAuthLinkageApplicable = app.config?.authentication?.accountPoolAuthLinkage === true;
  const authenticationTestsPassed = events.filter(event => event.details?.authentication_test_status === 'passed').length;
  const suite = suiteByKey.get(appSuiteKey(run.app_slug, run.suite_key));
  const expected = Number(suite?.config?.deviceCount || 12);
  const status = githubRun.conclusion === 'success' && passed === expected && events.length === expected && failed === 0
    ? 'passed'
    : 'failed';

  const priorSummary = run.summary && typeof run.summary === 'object' ? run.summary : {};
  await supabaseRequest(
    `qa_test_runs?run_id=eq.${encodeURIComponent(run.run_id)}`,
    {
      method: 'PATCH',
      prefer: 'return=minimal',
      body: {
        status,
        completed_at: githubRun.updated_at || new Date().toISOString(),
        summary: {
          ...priorSummary,
          reconciled: true,
          github_conclusion: githubRun.conclusion,
          github_run_url: githubRun.html_url,
          device_events_expected: expected,
          device_events_passed: passed,
          device_events_failed: failed,
          device_events_missing: Math.max(0, expected - passed),
          device_event_count: events.length,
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
            ? 'GitHub run completed successfully and all expected device events passed.'
            : 'GitHub run completed without a complete passing device matrix.'
        }
      }
    }
  );
  reconciled++;
  console.log(`Reconciled ${run.app_slug}/${run.workflow_run_id}: ${status} (${passed}/${expected} passed, ${failed} failed).`);
}

console.log(`QA run reconciliation complete: reconciled=${reconciled}, active=${stillActive}, skipped=${skipped}.`);

function appSuiteKey(appSlug, suiteKey) {
  return `${appSlug}::${suiteKey}`;
}
