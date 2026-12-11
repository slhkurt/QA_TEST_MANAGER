import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const baseUrl = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
if (!baseUrl || !serviceKey) throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.');
const registry = JSON.parse(readFileSync(resolve(process.cwd(), 'qa-platform/registry.json'), 'utf8'));
const headers = {
  apikey: serviceKey,
  Authorization: 'Bearer ' + serviceKey,
  'Content-Type': 'application/json',
  Prefer: 'resolution=merge-duplicates,return=minimal'
};
async function upsert(table, rows, conflict) {
  if (!rows.length) return;
  const response = await fetch(`${baseUrl}/rest/v1/${table}?on_conflict=${encodeURIComponent(conflict)}`, {
    method: 'POST', headers, body: JSON.stringify(rows)
  });
  if (!response.ok) throw new Error(`Registry sync failed for ${table} (${response.status}): ${(await response.text()).slice(0,400)}`);
}
await upsert('device_profiles', registry.deviceCatalog.map(d => ({
  profile_key: d.profileKey, display_name: d.displayName, platform: d.platform,
  os_version: d.osVersion || null, emulator_profile: d.emulatorProfile || null
})), 'profile_key');

for (const app of registry.apps.filter(a => a.enabled !== false)) {
  await upsert('app_registry', [{
    app_slug: app.slug, display_name: app.displayName, repository_full_name: app.repository,
    app_path: app.appPath, platform: app.platform, package_id: app.packageId || null,
    enabled: true, config: { build_system: app.buildSystem || null, gradle_module_path: app.gradleModulePath || null, gradle_module_task_path: app.gradleModuleTaskPath || null, qa_default_web_client_id_fallback: app.qaDefaultWebClientIdFallback === true, suite: app.suite, authentication: app.authentication || null }
  }], 'app_slug');
  await upsert('qa_test_suites', [{
    app_slug: app.slug, suite_key: app.suite, display_name: app.suite,
    enabled: true, config: app.suiteConfig || {}
  }], 'app_slug,suite_key');
  if (app.schedule) {
    await upsert('qa_test_schedules', [{
      app_slug: app.slug, suite_key: app.suite, cron_expression: app.schedule.cron,
      timezone: app.schedule.timezone || registry.platform.timezone, enabled: true
    }], 'app_slug,suite_key');
  }
  const assignments = (app.accountAssignments || []).map(a => ({
    app_slug: app.slug, account_no: a.accountNo, profile_key: a.profileKey, enabled: true
  }));
  await upsert('app_account_assignments', assignments, 'app_slug,account_no');
  console.log(`Synced ${app.slug}: ${assignments.length} account/device assignment(s).`);
}
console.log('Shared QA registry sync completed.');
