#!/usr/bin/env bash
set -euo pipefail

# Fail fast rather than silently falling back to slow software CPU emulation.
mkdir -p test-results
OUTPUT="test-results/emulator-accel-check.txt"
{
  echo "Host: $(uname -s) $(uname -m)"
  echo "Checking Android Emulator VM acceleration..."
  emulator -accel-check
} > "$OUTPUT" 2>&1 || {
  cat "$OUTPUT"
  echo "::error::Android Emulator acceleration check command failed."
  exit 1
}

cat "$OUTPUT"
case "$(uname -s)" in
  Linux)
    if ! grep -Eqi 'KVM.*installed and usable' "$OUTPUT"; then
      echo "::error::KVM is not available; refusing to run the emulator in slow software mode."
      exit 1
    fi
    ;;
  Darwin)
    if ! grep -Eqi 'Hypervisor\.Framework' "$OUTPUT"; then
      echo "::error::Hypervisor.Framework is unavailable; refusing to run the emulator in slow software mode."
      exit 1
    fi
    ;;
  *)
    echo "::error::Unsupported Android emulator host: $(uname -s)"
    exit 1
    ;;
esac
