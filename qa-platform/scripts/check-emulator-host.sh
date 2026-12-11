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
  echo "::error::Android Emulator hardware virtualization is unavailable on this runner."
  exit 1
}
cat "$OUTPUT"
