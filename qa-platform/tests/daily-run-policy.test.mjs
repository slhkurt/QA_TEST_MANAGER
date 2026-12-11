import test from 'node:test';
import assert from 'node:assert/strict';
import { isAllAppRun, isHealthyRun, shouldDispatchDailyBackup } from '../scripts/daily-run-policy.mjs';

test('completed failed manual all-app run does not suppress the daily backup', () => {
  assert.equal(shouldDispatchDailyBackup({
    dispatchRuns: [{ display_title: 'QA multi-app - all', status: 'completed', conclusion: 'failure' }]
  }), true);
});

test('completed cancelled manual all-app run does not suppress the daily backup', () => {
  assert.equal(shouldDispatchDailyBackup({
    dispatchRuns: [{ display_title: 'QA multi-app - all', status: 'completed', conclusion: 'cancelled' }]
  }), true);
});

test('active all-app run suppresses duplicate backup dispatch', () => {
  assert.equal(shouldDispatchDailyBackup({
    dispatchRuns: [{ display_title: 'QA multi-app - all', status: 'in_progress', conclusion: null }]
  }), false);
});

test('successful all-app push run suppresses duplicate backup dispatch', () => {
  assert.equal(shouldDispatchDailyBackup({
    pushRuns: [{ display_title: 'QA multi-app - all', status: 'completed', conclusion: 'success' }]
  }), false);
});

test('successful scheduled run suppresses backup dispatch', () => {
  assert.equal(shouldDispatchDailyBackup({
    scheduledRuns: [{ status: 'completed', conclusion: 'success' }]
  }), false);
});

test('failed scheduled run does not suppress backup dispatch', () => {
  assert.equal(shouldDispatchDailyBackup({
    scheduledRuns: [{ status: 'completed', conclusion: 'failure' }]
  }), true);
});

test('all-app title matching is case-insensitive and requires the all suffix', () => {
  assert.equal(isAllAppRun({ display_title: 'QA multi-app - ALL' }), true);
  assert.equal(isAllAppRun({ display_title: 'QA multi-app - esik' }), false);
});

test('only active or successful workflow runs are healthy', () => {
  assert.equal(isHealthyRun({ status: 'queued', conclusion: null }), true);
  assert.equal(isHealthyRun({ status: 'completed', conclusion: 'success' }), true);
  assert.equal(isHealthyRun({ status: 'completed', conclusion: 'failure' }), false);
});
