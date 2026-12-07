# Build locally, then deploy a staged release with shared-service health checks.
# --check validates local prerequisites without changing production.
# --prepare-only builds the release archive without uploading it.
$ErrorActionPreference = "Stop"

& node (Join-Path $PSScriptRoot "scripts\prepare-production-release.mjs") @args
exit $LASTEXITCODE
