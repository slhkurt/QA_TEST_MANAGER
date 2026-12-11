import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { supabaseRequest } from './supabase-rest.mjs';

const contextPath = resolve(process.env.GITHUB_WORKSPACE || process.cwd(), 'test-results/run-context.json');
const context = JSON.parse(readFileSync(contextPath, 'utf8'));
const registry = JSON.parse(readFileSync(resolve(process.cwd(), 'qa-platform/registry.json'), 'utf8'));
const appConfig = registry.apps.find(app => app.slug === context.app_slug);
if (!appConfig?.authentication?.provider || !Array.isArray(appConfig.authentication.methods)) {
  throw new Error(`Authentication metadata is missing for ${context.app_slug} in the central QA registry.`);
}
const status = process.env.QA_DEVICE_STATUS === 'success' ? 'passed' : 'failed';
const supabaseAuthLinkageApplicable = appConfig.authentication.accountPoolAuthLinkage === true;
const profileKey = process.env.QA_PROFILE_KEY || '';
const accountNo = Number(process.env.QA_ACCOUNT_NO || 0) || null;
const deviceName = process.env.QA_DEVICE_NAME || profileKey || 'unknown-device';
if (!profileKey || !accountNo || accountNo < 1 || accountNo > 12) {
  throw new Error('A valid QA_PROFILE_KEY and QA_ACCOUNT_NO are required to record a device result.');
}
const eventType = 'android_emulator_smoke';
const eventDetails = {
  device_name: deviceName,
  authenticated: false,
  account_slot_resolved: process.env.QA_ACCOUNT_SLOT_RESOLVED === 'true',
  account_status: process.env.QA_ACCOUNT_STATUS || 'unknown',
  mailbox_status: process.env.QA_MAILBOX_STATUS || 'unknown',
  google_account_status: process.env.QA_GOOGLE_ACCOUNT_STATUS || 'unknown',
  supabase_auth_user_linked: supabaseAuthLinkageApplicable && process.env.QA_SUPABASE_AUTH_USER_LINKED === 'true',
  supabase_auth_user_linkage_applicable: supabaseAuthLinkageApplicable,
  authentication_provider: appConfig.authentication.provider,
  authentication_test_status: 'not_configured',
  authentication_methods_supported: appConfig.authentication.methods,
  test_stage: 'launch_smoke_only',
  api_level: Number(process.env.QA_API_LEVEL || 0) || null,
  workflow_run_id: context.workflow_run_id,
  workflow_run_attempt: context.workflow_run_attempt || 1
};
const existingEvents = await supabaseRequest(
  `qa_test_events?select=event_id&run_id=eq.${encodeURIComponent(context.run_id)}&profile_key=eq.${encodeURIComponent(profileKey)}&event_type=eq.${encodeURIComponent(eventType)}`
);
if (!Array.isArray(existingEvents) || existingEvents.length > 1) {
  throw new Error(`Expected at most one existing QA event for ${context.app_slug}/${profileKey}.`);
}
const eventPayload = {
  run_id: context.run_id,
  app_slug: context.app_slug,
  profile_key: profileKey,
  account_no: accountNo,
  event_type: eventType,
  status,
  occurred_at: new Date().toISOString(),
  details: eventDetails
};
if (existingEvents.length === 1) {
  await supabaseRequest(`qa_test_events?event_id=eq.${existingEvents[0].event_id}`, {
    method: 'PATCH',
    prefer: 'return=minimal',
    body: eventPayload
  });
  console.log(`QA device result updated after retry: ${deviceName} = ${status}; authenticated=false`);
} else {
  await supabaseRequest('qa_test_events', {
    method: 'POST',
    prefer: 'return=minimal',
    body: eventPayload
  });
  console.log(`QA device result recorded: ${deviceName} = ${status}; authenticated=false`);
}
if (accountNo) {
  await supabaseRequest(`app_account_assignments?app_slug=eq.${encodeURIComponent(context.app_slug)}&account_no=eq.${accountNo}`, {
    method: 'PATCH',
    prefer: 'return=minimal',
    body: { last_tested_at: new Date().toISOString() }
  });
}
console.log(`QA device result recorded: ${deviceName} = ${status}; authenticated=false`);
