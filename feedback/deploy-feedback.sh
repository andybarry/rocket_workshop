#!/usr/bin/env bash
set -euo pipefail

# The shared Node helper builds locally and stages a release safely.
# Pass --check for local validation, or --prepare-only to build without upload.
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
exec node "$SCRIPT_DIR/scripts/prepare-production-release.mjs" "$@"
