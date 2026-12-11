import { appendFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { supabaseRequest } from './supabase-rest.mjs';

const appSlug = process.env.QA_APP_SLUG || '';
const accountNo = Number(process.env.QA_ACCOUNT_NO || 0);
const registry = JSON.parse(readFileSync(resolve(process.cwd(), 'qa-platform/registry.json'), 'utf8'));
const appConfig = registry.apps.find(app => app.slug === appSlug);
if (!appConfig?.authentication?.provider) throw new Error(`Authentication provider is missing for ${appSlug} in the QA registry.`);
const supabaseAuthLinkageApplicable = appConfig.authentication.provider === 'supabase';
if (!appSlug || !Number.isInteger(accountNo) || accountNo < 1 || accountNo > 12) {
  throw new Error('QA_APP_SLUG and a valid QA_ACCOUNT_NO (1-12) are required.');
}
const assignments = await supabaseRequest(
  `app_account_assignments?select=account_no,app_slug,profile_key,enabled&app_slug=eq.${encodeURIComponent(appSlug)}&account_no=eq.${accountNo}&enabled=eq.true`
);
if (!Array.isArray(assignments) || assignments.length !== 1) {
  throw new Error(`No unique enabled account assignment found for ${appSlug} / ${accountNo}.`);
}
const expectedProfile = process.env.QA_PROFILE_KEY || '';
if (expectedProfile && assignments[0].profile_key !== expectedProfile) {
  throw new Error(`Account assignment profile mismatch for ${appSlug} / ${accountNo}: expected ${expectedProfile}, received ${assignments[0].profile_key || 'empty'}.`);
}
const accounts = await supabaseRequest(
  `app_account_pool?select=account_no,email,email_provider,is_placeholder,status,mailbox_status,google_account_status,supabase_auth_user_id&account_no=eq.${accountNo}`
);
if (!Array.isArray(accounts) || accounts.length !== 1) {
  throw new Error(`Account pool entry ${accountNo} was not found.`);
}
const account = accounts[0];
if (account.is_placeholder !== false || !account.email || !/^.+@.+\..+$/.test(account.email)) {
  throw new Error(`Account ${accountNo} is not a populated real-email record.`);
}
if (process.env.GITHUB_ENV) {
  appendFileSync(process.env.GITHUB_ENV, [
    'QA_ACCOUNT_SLOT_RESOLVED=true',
    `QA_ACCOUNT_STATUS=${account.status || 'unknown'}`,
    `QA_MAILBOX_STATUS=${account.mailbox_status || 'unknown'}`,
    `QA_GOOGLE_ACCOUNT_STATUS=${account.google_account_status || 'unknown'}`,
    `QA_SUPABASE_AUTH_USER_LINKED=${supabaseAuthLinkageApplicable && account.supabase_auth_user_id ? 'true' : 'false'}`
  ].join('\n') + '\n');
}
if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, `email_ready=true\n`);
}
console.log(`Resolved account slot for ${appSlug} / ${accountNo}; account=${account.status || 'unknown'}, mailbox=${account.mailbox_status || 'unknown'}, Google=${account.google_account_status || 'unknown'}, Supabase user linked=${supabaseAuthLinkageApplicable ? Boolean(account.supabase_auth_user_id) : 'N/A'}. Email address masked.`);
