#!/usr/bin/env bash
set -euo pipefail

# The pre-emulator hook can run before the emulator binary is added to PATH.
# Validate KVM directly first, then run the emulator's own check when available.
mkdir -p test-results
OUTPUT="test-results/emulator-accel-check.txt"
{
  echo "Host: $(uname -s) $(uname -m)"
  echo "ANDROID_HOME=${ANDROID_HOME:-unset}"
  echo "ANDROID_SDK_ROOT=${ANDROID_SDK_ROOT:-unset}"
  echo "Checking Android Emulator hardware acceleration..."
  case "$(uname -s)" in
    Darwin)
      if [ "$(sysctl -n kern.hv_support 2>/dev/null || echo 0)" != "1" ]; then
        echo "Apple Hypervisor.framework is unavailable on this macOS runner."
        sysctl kern.hv_support 2>&1 || true
        exit 1
      fi
      echo "Apple Hypervisor.framework is available and enabled."
      EMULATOR_BIN="$(command -v emulator || true)"
      if [ -n "$EMULATOR_BIN" ]; then
        "$EMULATOR_BIN" -accel-check || true
      else
        echo "Emulator binary is not yet on PATH during the pre-launch hook; native macOS virtualization capability verified."
      fi
      ;;
    Linux)
      SDK_ROOT="${ANDROID_SDK_ROOT:-${ANDROID_HOME:-/usr/local/lib/android/sdk}}"
      EMULATOR_BIN="$(command -v emulator || true)"
      if [ -z "$EMULATOR_BIN" ] && [ -x "$SDK_ROOT/emulator/emulator" ]; then
        EMULATOR_BIN="$SDK_ROOT/emulator/emulator"
      fi
      if [ ! -e /dev/kvm ] || [ ! -r /dev/kvm ] || [ ! -w /dev/kvm ]; then
        echo "KVM is not installed and usable for this runner."
        ls -l /dev/kvm 2>&1 || true
        id
        exit 1
      fi
      echo "KVM is installed and usable via /dev/kvm."
      if [ -n "$EMULATOR_BIN" ]; then
        "$EMULATOR_BIN" -accel-check
      else
        echo "Emulator binary is not yet on PATH during the pre-launch hook; direct KVM access verified."
      fi
      ;;
    *)
      echo "Unsupported Android emulator host: $(uname -s)"
      exit 1
      ;;
  esac
} > "$OUTPUT" 2>&1 || {
  cat "$OUTPUT"
  echo "::error::Android Emulator hardware acceleration check failed."
  exit 1
}

cat "$OUTPUT"
