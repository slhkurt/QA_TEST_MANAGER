#!/usr/bin/env bash
set -euo pipefail

RESULTS_DIR="test-results"
SERIAL="\${ANDROID_SERIAL:-emulator-5554}"
PACKAGE_ID="\${QA_PACKAGE_ID:?QA_PACKAGE_ID is required}"
DEVICE_NAME="\${QA_DEVICE_NAME:-$SERIAL}"
API_LEVEL="\${QA_API_LEVEL:-unknown}"

mkdir -p "$RESULTS_DIR"

run_with_timeout() {
  local timeout_seconds="$1"
  shift
  python3 - "$timeout_seconds" "$@" <<'PY'
import subprocess
import sys

timeout_seconds = float(sys.argv[1])
command = sys.argv[2:]
try:
    result = subprocess.run(
        command,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        errors='replace',
        timeout=timeout_seconds
    )
    sys.stdout.write(result.stdout or "")
    sys.exit(result.returncode)
except subprocess.TimeoutExpired as error:
    if error.stdout:
        output = error.stdout if isinstance(error.stdout, str) else error.stdout.decode("utf-8", "replace")
        sys.stdout.write(output)
    print("Command timed out after {}s: {}".format(timeout_seconds, " ".join(command)), file=sys.stderr)
    sys.exit(124)
PY
}

collect_diagnostics() {
  run_with_timeout 10 adb -s "$SERIAL" devices -l > "$RESULTS_DIR/adb-devices.txt" 2>&1 || true
  run_with_timeout 20 adb -s "$SERIAL" logcat -b all -d -v threadtime > "$RESULTS_DIR/android-logcat.txt" 2>&1 || true
  run_with_timeout 15 adb -s "$SERIAL" logcat -b crash -d -v threadtime > "$RESULTS_DIR/android-crash-logcat.txt" 2>&1 || true
  run_with_timeout 15 adb -s "$SERIAL" shell dumpsys activity activities > "$RESULTS_DIR/android-activities.txt" 2>&1 || true
  run_with_timeout 15 adb -s "$SERIAL" shell dumpsys package "$PACKAGE_ID" > "$RESULTS_DIR/android-package.txt" 2>&1 || true
  run_with_timeout 10 adb -s "$SERIAL" shell getprop > "$RESULTS_DIR/android-getprop.txt" 2>&1 || true
  run_with_timeout 10 adb -s "$SERIAL" shell service check activity > "$RESULTS_DIR/android-activity-service.txt" 2>&1 || true
  run_with_timeout 10 adb -s "$SERIAL" shell service check package > "$RESULTS_DIR/android-package-service.txt" 2>&1 || true
  run_with_timeout 10 adb -s "$SERIAL" shell cat /proc/meminfo > "$RESULTS_DIR/android-meminfo.txt" 2>&1 || true
  run_with_timeout 15 adb -s "$SERIAL" shell screencap -p /sdcard/qa-screen.png >/dev/null 2>&1 && run_with_timeout 15 adb -s "$SERIAL" pull /sdcard/qa-screen.png "$RESULTS_DIR/screenshot.png" >/dev/null 2>&1 || true
  run_with_timeout 20 adb -s "$SERIAL" shell uiautomator dump /sdcard/qa-ui.xml >/dev/null 2>&1 && run_with_timeout 15 adb -s "$SERIAL" pull /sdcard/qa-ui.xml "$RESULTS_DIR/ui-hierarchy.xml" >/dev/null 2>&1 || true
}

fail() {
  local message="$1"
  echo "::error::$message"
  collect_diagnostics
  printf '{"status":"failed","device":"%s","api_level":"%s","package_id":"%s","reason":"%s"}\n' "$DEVICE_NAME" "$API_LEVEL" "$PACKAGE_ID" "$message" > "$RESULTS_DIR/smoke-result.json"
  exit 1
}

run_with_timeout 10 adb -s "$SERIAL" reconnect offline >/dev/null 2>&1 || true

DEVICE_STATE=""
for attempt in $(seq 1 25); do
  DEVICE_STATE="$(run_with_timeout 5 adb -s "$SERIAL" get-state 2>/dev/null || true)"
  if [ "$DEVICE_STATE" = "device" ]; then
    break
  fi
  sleep 2
done
if [ "$DEVICE_STATE" != "device" ]; then
  fail "ADB did not reach device state for $DEVICE_NAME"
fi

BOOTED=""
for attempt in $(seq 1 15); do
  BOOTED="$(run_with_timeout 5 adb -s "$SERIAL" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r' || true)"
  if [ "$BOOTED" = "1" ]; then
    break
  fi
  sleep 2
done
if [ "$BOOTED" != "1" ]; then
  fail "Android boot did not complete on $DEVICE_NAME / API $API_LEVEL"
fi

wait_for_android_services() {
  local attempt probe
  for attempt in $(seq 1 10); do
    probe="$(run_with_timeout 10 adb -s "$SERIAL" shell 'service check activity; service check package; dumpsys activity activities; pm list packages' 2>/dev/null || true)"
    if printf '%s' "$probe" | grep -q 'Service activity: found' &&
       printf '%s' "$probe" | grep -q 'Service package: found' &&
       printf '%s' "$probe" | grep -q 'ACTIVITY MANAGER ACTIVITIES' &&
       printf '%s' "$probe" | grep -q '^package:'; then
      return 0
    fi
    sleep 2
  done
  return 1
}

if ! wait_for_android_services; then
  echo "Android boot property completed, but ActivityManager/PackageManager are unhealthy; rebooting emulator once."
  run_with_timeout 15 adb -s "$SERIAL" reboot >/dev/null 2>&1 || true
  DEVICE_STATE=""
  for attempt in $(seq 1 30); do
    DEVICE_STATE="$(run_with_timeout 5 adb -s "$SERIAL" get-state 2>/dev/null || true)"
    if [ "$DEVICE_STATE" = "device" ]; then
      break
    fi
    sleep 2
  done
  BOOTED=""
  for attempt in $(seq 1 45); do
    BOOTED="$(run_with_timeout 5 adb -s "$SERIAL" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r' || true)"
    if [ "$BOOTED" = "1" ]; then
      break
    fi
    sleep 2
  done
  if [ "$DEVICE_STATE" != "device" ] || [ "$BOOTED" != "1" ] || ! wait_for_android_services; then
    fail "Android core services remained unavailable after one emulator reboot on $DEVICE_NAME / API $API_LEVEL"
  fi
fi

if [ ! -s "$RESULTS_DIR/app-debug.apk" ]; then
  fail "Built APK is missing from $RESULTS_DIR"
fi

run_with_timeout 10 adb -s "$SERIAL" logcat -c >/dev/null 2>&1 || true
if ! run_with_timeout 180 adb -s "$SERIAL" install -r "$RESULTS_DIR/app-debug.apk"; then
  echo "APK installation failed or timed out; verifying Android services and retrying once."
  if ! wait_for_android_services || ! run_with_timeout 180 adb -s "$SERIAL" install -r "$RESULTS_DIR/app-debug.apk"; then
    fail "APK installation failed or timed out on $DEVICE_NAME"
  fi
fi

INSTALLED_PATH="$(run_with_timeout 15 adb -s "$SERIAL" shell pm path "$PACKAGE_ID" 2>/dev/null | tr -d '\r' || true)"
if [ -z "$INSTALLED_PATH" ]; then
  fail "Package $PACKAGE_ID is not installed on $DEVICE_NAME"
fi

if ! run_with_timeout 60 adb -s "$SERIAL" shell monkey -p "$PACKAGE_ID" -c android.intent.category.LAUNCHER 1; then
  fail "Launcher start failed on $DEVICE_NAME"
fi

APP_PID=""
for attempt in $(seq 1 30); do
  APP_PID="$(run_with_timeout 10 adb -s "$SERIAL" shell pidof "$PACKAGE_ID" 2>/dev/null | tr -d '\r' || true)"
  if [ -n "$APP_PID" ]; then
    break
  fi
  sleep 2
done
if [ -z "$APP_PID" ]; then
  fail "App process did not remain alive after launch on $DEVICE_NAME / API $API_LEVEL"
fi

sleep 5
STABLE_PID="$(run_with_timeout 10 adb -s "$SERIAL" shell pidof "$PACKAGE_ID" 2>/dev/null | tr -d '\r' || true)"
if [ -z "$STABLE_PID" ]; then
  fail "App process exited shortly after launch on $DEVICE_NAME / API $API_LEVEL"
fi

run_with_timeout 15 adb -s "$SERIAL" shell screencap -p /sdcard/qa-screen.png >/dev/null 2>&1 && run_with_timeout 15 adb -s "$SERIAL" pull /sdcard/qa-screen.png "$RESULTS_DIR/screenshot.png" >/dev/null 2>&1 || true
run_with_timeout 20 adb -s "$SERIAL" shell uiautomator dump /sdcard/qa-ui.xml >/dev/null 2>&1 && run_with_timeout 15 adb -s "$SERIAL" pull /sdcard/qa-ui.xml "$RESULTS_DIR/ui-hierarchy.xml" >/dev/null 2>&1 || true
run_with_timeout 15 adb -s "$SERIAL" shell dumpsys activity activities > "$RESULTS_DIR/android-activities.txt" 2>&1 || true
run_with_timeout 15 adb -s "$SERIAL" shell dumpsys package "$PACKAGE_ID" > "$RESULTS_DIR/android-package.txt" 2>&1 || true
run_with_timeout 15 adb -s "$SERIAL" logcat -b crash -d -v threadtime > "$RESULTS_DIR/android-crash-logcat.txt" 2>&1 || true

printf '{"status":"passed","device":"%s","api_level":"%s","package_id":"%s","pid":"%s","authenticated":false}\n' "$DEVICE_NAME" "$API_LEVEL" "$PACKAGE_ID" "$APP_PID" > "$RESULTS_DIR/smoke-result.json"
printf 'PASS: %s / API %s / PID %s\n' "$DEVICE_NAME" "$API_LEVEL" "$APP_PID"
