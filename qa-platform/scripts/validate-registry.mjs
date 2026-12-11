import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(process.cwd());
const registry = JSON.parse(readFileSync(resolve(root, 'qa-platform/registry.json'), 'utf8'));
if (registry.schemaVersion !== 1 || !Array.isArray(registry.apps) || !Array.isArray(registry.deviceCatalog)) {
  throw new Error('Unsupported QA registry schema.');
}
if (!registry.platform?.timezone) throw new Error('Platform timezone is required.');
const testWindow = registry.platform.testWindow;
if (!testWindow?.daily || !testWindow?.weekendsIncluded || testWindow?.continuous !== true ||
    testWindow?.timezone !== registry.platform.timezone || testWindow?.endDate) {
  throw new Error('QA schedule must be continuous, daily, include weekends and have no end date.');
}
const deviceKeys = new Set();
for (const device of registry.deviceCatalog) {
  if (!device.profileKey || deviceKeys.has(device.profileKey)) throw new Error('Missing or duplicate device profile key.');
  if (!['android', 'ios', 'web'].includes(device.platform)) throw new Error('Unsupported device platform: ' + device.profileKey);
  deviceKeys.add(device.profileKey);
}
const slugs = new Set();
const packages = new Set();
for (const app of registry.apps) {
  if (!/^[a-z0-9][a-z0-9_-]{1,62}$/.test(app.slug || '')) throw new Error('Invalid app slug.');
  if (slugs.has(app.slug)) throw new Error('Duplicate app slug: ' + app.slug);
  slugs.add(app.slug);
  if (!app.displayName || !app.repository || !app.appPath || !app.platform || !app.suite) throw new Error('Missing required app metadata: ' + app.slug);
  if (!['supabase', 'firebase'].includes(app.authentication?.provider) ||
      !Array.isArray(app.authentication?.methods) || app.authentication.methods.length === 0 ||
      !app.authentication?.automatedSignInTest) {
    throw new Error('Authentication provider, methods and test prerequisite must be declared: ' + app.slug);
  }
  if (typeof app.authentication.accountPoolAuthLinkage !== 'boolean' ||
      (app.authentication.accountPoolAuthLinkage && app.authentication.provider !== 'supabase')) {
    throw new Error('App-specific account-pool Auth linkage must be explicitly declared and may only apply to Supabase apps: ' + app.slug);
  }
  if (!['android', 'ios', 'web', 'cross_platform'].includes(app.platform)) throw new Error('Unsupported platform for ' + app.slug);
  if (!['expo', 'gradle'].includes(app.buildSystem)) throw new Error('Unsupported build system for ' + app.slug);
  if (app.buildSystem === 'gradle') {
    const modulePath = app.gradleModulePath || 'app';
    const taskPath = app.gradleModuleTaskPath || 'app';
    if (typeof modulePath !== 'string' || modulePath.startsWith('/') || modulePath.split(/[\\/]/).includes('..')) {
      throw new Error('Gradle module path must be relative to appPath: ' + app.slug);
    }
    if (typeof taskPath !== 'string' || taskPath.startsWith(':') || taskPath.split(':').some(part => !/^[A-Za-z0-9_-]+$/.test(part))) {
      throw new Error('Gradle task path must be a colon-free project path: ' + app.slug);
    }
  }
  if (app.qaDefaultWebClientIdFallback && app.buildSystem !== 'gradle') {
    throw new Error('Google client resource fallback is only supported for Gradle Android apps: ' + app.slug);
  }
  if (app.platform === 'android' && !app.packageId) throw new Error('Android packageId is required: ' + app.slug);
  if (app.packageId) {
    if (packages.has(app.packageId)) throw new Error('Duplicate packageId: ' + app.packageId);
    packages.add(app.packageId);
  }
  if (typeof app.appPath !== 'string' || app.appPath.startsWith('/') || app.appPath.split(/[\\/]/).includes('..')) {
    throw new Error('App path must be a relative path inside its repository: ' + app.slug);
  }
  if (!Array.isArray(app.deviceProfiles) || app.deviceProfiles.length === 0) throw new Error('At least one device profile is required: ' + app.slug);
  const profileSet = new Set();
  for (const profileKey of app.deviceProfiles) {
    if (!deviceKeys.has(profileKey)) throw new Error('Unknown device profile ' + profileKey + ' in ' + app.slug);
    if (profileSet.has(profileKey)) throw new Error('Duplicate device profile ' + profileKey + ' in ' + app.slug);
    profileSet.add(profileKey);
  }
  const accountNos = new Set();
  const assignedProfiles = new Set();
  for (const assignment of app.accountAssignments || []) {
    if (!Number.isInteger(assignment.accountNo) || assignment.accountNo < 1 || accountNos.has(assignment.accountNo)) throw new Error('Invalid or duplicate account assignment in ' + app.slug);
    if (!profileSet.has(assignment.profileKey)) throw new Error('Assignment uses an unregistered device profile in ' + app.slug);
    if (assignedProfiles.has(assignment.profileKey)) throw new Error('Multiple accounts assigned to the same device profile in ' + app.slug);
    assignedProfiles.add(assignment.profileKey);
    accountNos.add(assignment.accountNo);
  }
  if (app.platform === 'android' && (accountNos.size !== app.deviceProfiles.length || assignedProfiles.size !== app.deviceProfiles.length)) {
    throw new Error('Every Android device profile must have exactly one account assignment in ' + app.slug);
  }
  if (app.schedule && (!app.schedule.cron || app.schedule.timezone !== registry.platform.timezone)) {
    throw new Error('Schedule must define a cron using the platform timezone: ' + app.slug);
  }
  if (app.suiteConfig?.deviceCount !== app.deviceProfiles.length) {
    throw new Error('Suite deviceCount must match the registered device profile count: ' + app.slug);
  }
}
console.log(`QA registry PASS: ${registry.apps.length} app(s), ${deviceKeys.size} device profile(s).`);
