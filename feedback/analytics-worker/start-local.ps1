# Start only the local Feedback API, with its read-only Cloudflare connection.
# Nothing in this file is used by the production release.
$ErrorActionPreference = 'Stop'
$directory = Join-Path $env:LOCALAPPDATA 'StageOneEducation\WebsiteAnalytics'
$endpoint = [IO.File]::ReadAllText((Join-Path $directory 'report-origin.txt')).Trim()
if ($endpoint -cne 'https://stageone-analytics.rkipp.workers.dev') {
    throw 'Unexpected analytics service address. Check the verified Worker origin.'
}
$encrypted = [IO.File]::ReadAllText((Join-Path $directory 'report-token.dpapi'))
$secret = ConvertTo-SecureString -String $encrypted
if ($secret.Length -ne 64) { throw 'Unexpected local reporting credential.' }

$env:NODE_ENV = 'development'
$env:FEEDBACK_BIND_HOST = '127.0.0.1'
$env:WEBSITE_ANALYTICS_URL = $endpoint
$env:WEBSITE_ANALYTICS_TOKEN = [Net.NetworkCredential]::new('', $secret).Password
try {
    & node (Join-Path $PSScriptRoot '..\server.js')
} finally {
    $env:WEBSITE_ANALYTICS_TOKEN = $null
    $secret.Dispose()
}
