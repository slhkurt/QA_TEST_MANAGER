import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { supabaseRequest } from './supabase-rest.mjs';

const contextPath = resolve(process.env.GITHUB_WORKSPACE || process.cwd(), 'test-results/run-context.json');
const context = JSON.parse(readFileSync(contextPath, 'utf8'));
const status = process.env.QA_DEVICE_STATUS === 'success' ? 'passed' : 'failed';
const profileKey = process.env.QA_PROFILE_KEY;
const accountNo = Number(process.env.QA_ACCOUNT_NO || 0) || null;
const deviceName = process.env.QA_DEVICE_NAME || profileKey || 'unknown-device';
let assignedEmail = null;
if (accountNo) {
  const accounts = await supabaseRequest(`app_account_pool?select=email,is_placeholder&account_no=eq.${accountNo}`);
  if (Array.isArray(accounts) && accounts.length === 1 && accounts[0].is_placeholder === false) {
    assignedEmail = accounts[0].email || null;
  }
}
await supabaseRequest('qa_test_events', {
  method: 'POST',
  prefer: 'return=minimal',
  body: {
    run_id: context.run_id,
    app_slug: context.app_slug,
    profile_key: profileKey || null,
    account_no: accountNo,
    event_type: 'android_emulator_smoke',
    status,
    details: {
      device_name: deviceName,
      authenticated: false,
      assigned_email: assignedEmail,
      test_stage: 'launch_smoke_only',
      api_level: Number(process.env.QA_API_LEVEL || 0) || null,
      workflow_run_id: context.workflow_run_id
    }
  }
});
if (accountNo) {
  await supabaseRequest(`app_account_assignments?app_slug=eq.${encodeURIComponent(context.app_slug)}&account_no=eq.${accountNo}`, {
    method: 'PATCH',
    prefer: 'return=minimal',
    body: { last_tested_at: new Date().toISOString() }
  });
}
console.log(`QA device result recorded: ${deviceName} = ${status}; authenticated=false`);
