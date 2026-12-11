import { appendFileSync, writeFileSync } from 'node:fs';
import { supabaseRequest } from './supabase-rest.mjs';

const workflowRunId = Number(process.env.QA_PARENT_RUN_ID || 0);
const workflowUrl = process.env.QA_PARENT_RUN_URL || '';
const workflowRunAttempt = Number(process.env.QA_PARENT_RUN_ATTEMPT || 1) || 1;
const repository = process.env.GITHUB_REPOSITORY || 'slhkurt/QA_TEST_MANAGER';
const eventName = process.env.QA_PARENT_EVENT || 'unknown';
if (!Number.isSafeInteger(workflowRunId) || workflowRunId < 1) {
  throw new Error('QA_PARENT_RUN_ID must be a valid GitHub Actions run ID.');
}

const [candidateRuns, appConfigs] = await Promise.all([
  supabaseRequest(`qa_test_runs?select=run_id,app_slug,status,summary,started_at,completed_at&workflow_run_id=eq.${workflowRunId}&order=app_slug.asc`),
  supabaseRequest('app_registry?select=app_slug,config')
]);
const runs = candidateRuns.filter(run => run.summary?.workflow_repository_full_name === repository);
const appConfigBySlug = new Map(appConfigs.map(app => [app.app_slug, app.config || {}]));
if (!Array.isArray(runs) || runs.length === 0) {
  const conclusion = (process.env.QA_PARENT_CONCLUSION || 'unknown').toUpperCase();
  const subject = `[QA ${conclusion}] Multi-App Test — ${workflowRunId} (attempt ${workflowRunAttempt})`;
  const text = [
    'QA TEST REPORT',
    `GitHub run: ${workflowRunId} (attempt ${workflowRunAttempt})`,
    `Repository: ${repository}`,
    `Trigger: ${eventName}`,
    `Workflow conclusion: ${conclusion}`,
    'No per-app Supabase run records were created for this workflow run.',
    'This can happen when a run is cancelled or stopped before app jobs register.',
    '',
    `GitHub Actions: ${workflowUrl}`
  ].join('\n') + '\n';
  const html = `<!doctype html><html><body style="font-family:Arial,sans-serif;color:#202124"><h2>QA Test Report</h2><p>GitHub run: ${workflowRunId} (attempt ${workflowRunAttempt})<br>Workflow conclusion: ${conclusion}</p><p>No per-app Supabase run records were created. The workflow may have been cancelled before app jobs registered.</p><p><a href="${workflowUrl}">Open GitHub Actions run</a></p></body></html>\n`;
  writeFileSync('qa-report.txt', text);
  writeFileSync('qa-report.html', html);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `subject=${subject}\nreport_generated=true\n`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## ${subject}\n\nNo per-app Supabase run records were created.\n\n${workflowUrl}\n`);
  console.log(`Prepared no-record report for workflow run ${workflowRunId} (conclusion=${conclusion}).`);
  process.exit(0);
}

const parentConclusion = process.env.QA_PARENT_CONCLUSION || 'unknown';
for (const run of runs) {
  if (run.status === 'running') {
    const summary = run.summary && typeof run.summary === 'object' ? run.summary : {};
    const reason = `Parent GitHub workflow completed with conclusion=${parentConclusion} before this app run finalized; treated as incomplete.`;
    await supabaseRequest(`qa_test_runs?run_id=eq.${encodeURIComponent(run.run_id)}`, {
      method: 'PATCH',
      prefer: 'return=minimal',
      body: {
        status: 'failed',
        completed_at: new Date().toISOString(),
        summary: {
          ...summary,
          reconciled: true,
          stale_run: true,
          github_conclusion: parentConclusion,
          authentication_verified: false,
          reconciliation_reason: reason
        }
      }
    });
    run.status = 'failed';
    run.summary = { ...summary, stale_run: true, reconciliation_reason: reason };
  }
}

const labels = { niyet: 'NİYET', esik: 'EŞİK', cvradar: 'CV Radar' };
const allSmokePassed = runs.length === 3 && runs.every(run => run.status === 'passed');
const allAuthPassed = allSmokePassed && runs.every(run => run.summary?.authentication_verified === true);
const overallLabel = allAuthPassed ? 'FULL PASS' : allSmokePassed ? 'SMOKE PASS — AUTH NOT VERIFIED' : 'REVIEW REQUIRED';
const subject = `[QA ${allAuthPassed ? 'FULL PASS' : allSmokePassed ? 'SMOKE' : 'RESULT'}] Multi-App Test — ${workflowRunId} (attempt ${workflowRunAttempt})`;
const rows = runs.map(run => {
  const summary = run.summary && typeof run.summary === 'object' ? run.summary : {};
  return {
    appSlug: run.app_slug,
    app: labels[run.app_slug] || run.app_slug,
    status: run.status || 'unknown',
    build: summary.build_result || 'unknown',
    device: summary.device_matrix_result || 'unknown',
    passed: Number(summary.device_events_passed || 0),
    failed: Number(summary.device_events_failed || 0),
    missing: Number(summary.device_events_missing || 0),
    failedDevices: Array.isArray(summary.failed_devices) ? summary.failed_devices : [],
    accountSlotsResolved: Number(summary.account_readiness?.account_slots_resolved || 0),
    mailboxesVerified: Number(summary.account_readiness?.mailboxes_verified || 0),
    googleAccountsVerified: Number(summary.account_readiness?.google_accounts_verified || 0),
    supabaseAuthUsersLinked: Number(summary.account_readiness?.supabase_auth_users_linked || 0),
    supabaseAuthLinkageApplicable: appConfigBySlug.get(run.app_slug)?.authentication?.accountPoolAuthLinkage === true,
    authTestsPassed: Number(summary.account_readiness?.authentication_tests_passed || 0),
    expected: Number(summary.device_events_expected || 12),
    auth: summary.authentication_verified === true ? 'verified' : 'not tested'
  };
});

const textLines = [
  'QA TEST REPORT',
  `GitHub run: ${workflowRunId} (attempt ${workflowRunAttempt})`,
  `Repository: ${repository}`,
  `Trigger: ${eventName}`,
  `Overall: ${overallLabel}`,
  '',
  ...rows.flatMap(row => [
    `${row.app}: ${row.status.toUpperCase()}`,
    `  Build: ${row.build}; device matrix: ${row.device}`,
    `  Devices: ${row.passed}/${row.expected} passed, ${row.failed} failed, ${row.missing} missing`,
    `  Failed devices: ${row.failedDevices.length ? row.failedDevices.join(', ') : 'none recorded'}`,
    `  Account slots resolved: ${row.accountSlotsResolved}/${row.expected}; verified mailboxes: ${row.mailboxesVerified}/${row.expected}; verified Google accounts: ${row.googleAccountsVerified}/${row.expected}; linked Supabase users: ${row.supabaseAuthLinkageApplicable ? `${row.supabaseAuthUsersLinked}/${row.expected}` : 'N/A'}`,
    `  Authentication tests passed: ${row.authTestsPassed}/${row.expected}`,
    `  Authentication: ${row.auth}`
  ]),
  '',
  `GitHub Actions: ${workflowUrl}`,
  'Note: launcher smoke tests do not verify authenticated sign-in.'
];
const esc = value => String(value).replace(/[&<>"]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char]);
const tableRows = rows.map(row => `<tr><td>${esc(row.app)}</td><td>${esc(row.status.toUpperCase())}</td><td>${esc(row.build)}</td><td>${esc(row.device)}</td><td>${row.passed}/${row.expected}</td><td>${row.failed}</td><td>${row.missing}</td><td>${esc(row.failedDevices.join(', ') || 'none recorded')}</td><td>${row.accountSlotsResolved}/${row.expected} slots; ${row.mailboxesVerified}/${row.expected} mailboxes; ${row.googleAccountsVerified}/${row.expected} Google</td><td>${row.supabaseAuthLinkageApplicable ? `${row.supabaseAuthUsersLinked}/${row.expected}` : 'N/A'}</td><td>${row.authTestsPassed}/${row.expected}</td><td>${esc(row.auth)}</td></tr>`).join('');
const html = `<!doctype html><html><body style="font-family:Arial,sans-serif;color:#202124"><h2>QA Test Report</h2><p><b>GitHub run:</b> ${workflowRunId} (attempt ${workflowRunAttempt})<br><b>Repository:</b> ${esc(repository)}<br><b>Trigger:</b> ${esc(eventName)}<br><b>Overall:</b> ${esc(overallLabel)}</p><table border="1" cellpadding="8" cellspacing="0" style="border-collapse:collapse"><thead><tr><th>App</th><th>Status</th><th>Build</th><th>Device matrix</th><th>Passed</th><th>Failed</th><th>Missing</th><th>Failed device names</th><th>Account readiness</th><th>Supabase users</th><th>Auth tests</th><th>Authentication</th></tr></thead><tbody>${tableRows}</tbody></table><p><a href="${esc(workflowUrl)}">Open GitHub Actions run</a></p><p>Note: launcher smoke tests do not verify authenticated sign-in.</p></body></html>`;
writeFileSync('qa-report.txt', textLines.join('\n') + '\n');
writeFileSync('qa-report.html', html + '\n');
if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, `subject=${subject}\nreport_generated=true\n`);
}
if (process.env.GITHUB_STEP_SUMMARY) {
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## ${subject}\n\n${textLines.slice(0, 5).join('\n')}\n\n${workflowUrl}\n`);
}
console.log(`Prepared email report for ${runs.length} app(s); overall=${overallLabel.toLowerCase()}.`);
