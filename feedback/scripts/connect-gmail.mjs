// Run locally with Node 20+ using the reporting desktop client's JSON file.
// Only the Cloudflare secret receives the refresh token. No mail is sent here.
import { randomBytes, createHash } from 'node:crypto'
import { readFileSync, realpathSync } from 'node:fs'
import { createServer } from 'node:http'
import { spawnSync } from 'node:child_process'
import { resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { accessToken, sender, sendScope, tokenEndpoint } from '../analytics-worker/gmail.js'

const worker = fileURLToPath(new URL('../analytics-worker/', import.meta.url))
const secret = () => randomBytes(32).toString('base64url')
// Only show our own fixed explanations. Never echo a Google response, code or URL.
class SetupError extends Error {}
const requireValue = (ok, reason) => { if (!ok) throw new SetupError(reason) }

export function authorization(client, redirect, state, verifier) {
  requireValue(client?.project_id === 'stageoneed' && client.client_secret &&
    /^[\w-]+\.apps\.googleusercontent\.com$/.test(client.client_id), 'Use the Stage One desktop client.')
  const params = new URLSearchParams({
    client_id: client.client_id, redirect_uri: redirect, response_type: 'code', state,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256', access_type: 'offline', prompt: 'consent',
    login_hint: sender, scope: 'openid email ' + sendScope
  })
  return 'https://accounts.google.com/o/oauth2/v2/auth?' + params
}

export async function exchange(client, redirect, verifier, code, request = fetch) {
  const signal = AbortSignal.timeout(20000)
  const response = await request(tokenEndpoint, {
    method: 'POST', redirect: 'error', signal,
    body: new URLSearchParams({
      client_id: client.client_id, client_secret: client.client_secret,
      grant_type: 'authorization_code', code, redirect_uri: redirect, code_verifier: verifier
    })
  })
  requireValue(response.ok, 'Google declined the authorization.')
  const result = await response.json()
  if (typeof result.scope === 'string') {
    requireValue(result.scope.split(' ').includes(sendScope),
      'Gmail sending was not authorized. On the next Google consent screen, select “Send email on your behalf” before continuing.')
  }
  requireValue(result.refresh_token && !result.refresh_token_expires_in, 'A lasting offline grant is required.')
  const auth = {account: sender, clientId: client.client_id, clientSecret: client.client_secret,
    refreshToken: result.refresh_token}
  // Test the actual refresh path and verify the identity before any secret write.
  const token = await accessToken(auth, request, signal)
  requireValue(token, 'Check the send-only grant.')
  const identity = await request('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: {Authorization: 'Bearer ' + token}, redirect: 'error', signal
  })
  requireValue(identity.ok, 'Google could not verify the account.')
  const user = await identity.json()
  requireValue(user.email_verified === true && user.email?.toLowerCase() === sender, 'Wrong reporting account.')
  return auth
}

function main() {
  const [file, wrangler] = process.argv.slice(2)
  requireValue(file && wrangler, 'Specify the desktop client JSON and Wrangler JS paths.')
  const path = realpathSync(file)
  const root = resolve(worker, '../..') + sep
  requireValue(!path.toLowerCase().startsWith(root.toLowerCase()), 'Keep client credentials outside the repository.')
  const client = JSON.parse(readFileSync(path, 'utf8')).installed
  const cli = realpathSync(wrangler)
  const config = JSON.parse(readFileSync(resolve(worker, 'wrangler.jsonc'), 'utf8'))
  requireValue(config.name === 'stageone-analytics' && config.vars.MAIL_ENABLED === 'false' &&
    config.vars.FEEDBACK_SUMMARY_ENABLED === 'false' && config.vars.MANUAL_MAIL_ENABLED === 'false',
    'Pause scheduled and manual mail before connecting.')
  const state = secret(), verifier = secret(), start = '/start/' + secret()
  let redirect, authURL, busy = false
  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Content-Type', 'text/plain; charset=utf-8')
    const reject = () => res.writeHead(400).end('Invalid request.')
    if (req.method !== 'GET' || req.headers.host !== new URL(redirect).host || busy) return reject()
    if (req.url === start) return res.writeHead(302, {Location: authURL}).end()
    const url = new URL(req.url, redirect)
    if (url.origin !== redirect || url.pathname !== '/' || url.searchParams.get('state') !== state) return reject()
    busy = true
    try {
      const code = url.searchParams.get('code')
      requireValue(code && !url.searchParams.has('error'), 'Authorization cancelled.')
      const auth = await exchange(client, redirect + '/', verifier, code)
      const saved = spawnSync(process.execPath, [cli, 'secret', 'put', 'GMAIL_OAUTH', '--name', config.name], {
        cwd: worker, input: JSON.stringify(auth), stdio: ['pipe', 'ignore', 'ignore'],
        windowsHide: true, timeout: 60000, env: {...process.env, WRANGLER_SEND_METRICS: 'false'}
      })
      requireValue(saved.status === 0, 'Could not store the Worker secret.')
      console.log('Gmail send authorization saved for ' + sender + '. Report emails remain off.')
      res.end('Gmail connected for Stage One. Report emails remain off until enabled separately.')
      process.exitCode = 0
    } catch (error) {
      const reason = error instanceof SetupError ? error.message : 'The connection to Google or Cloudflare could not be confirmed.'
      console.error(reason)
      res.writeHead(400).end('Setup incomplete. ' + reason + '\n\nReturn to Codex. Do not share the browser address.')
    } finally {
      clearTimeout(timer)
      server.close()
    }
  })
  process.exitCode = 1
  const timer = setTimeout(() => { server.close(); console.error('Authorization timed out.') }, 600000)
  server.listen(0, '127.0.0.1', () => {
    redirect = 'http://127.0.0.1:' + server.address().port
    try {
      authURL = authorization(client, redirect + '/', state, verifier)
      console.log('Open this one-time local link on this computer within ten minutes: ' + redirect + start)
    } catch { clearTimeout(timer); server.close(); console.error('Expected a Stage One desktop OAuth client.') }
  })
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main() } catch { console.error('Check client file, Wrangler path, and disabled mail settings.'); process.exitCode = 1 }
}
