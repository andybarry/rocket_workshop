import { reportRecipient } from '../src/analytics/recipient.js'

// The authorized Gmail account remains the sender, independent of forwarding.
export const sender = 'workshop@stageoneeducation.com'
export const sendScope = 'https://www.googleapis.com/auth/gmail.send'
export const tokenEndpoint = 'https://oauth2.googleapis.com/token'

function credentials(env) {
  try {
    if (!env.GMAIL_OAUTH) return
    const data = JSON.parse(env.GMAIL_OAUTH)
    if (data.account === sender && typeof data.clientId === 'string' &&
        data.clientId.endsWith('.apps.googleusercontent.com') &&
        typeof data.clientSecret === 'string' && data.clientSecret &&
        typeof data.refreshToken === 'string' && data.refreshToken) return data
  } catch { /* Unconfigured or malformed secret. */ }
}

export const senderReady = env => !!credentials(env)

function base64(value) {
  const bytes = new TextEncoder().encode(value)
  let binary = ''
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192))
  }
  return btoa(binary)
}

// Fold UTF-8 headers at encoded-word boundaries. Only server-built templates
// supply content. Never copy addresses or headers from a payload.
function mime(id, {subject, text, html}) {
  if (!/^[a-z0-9-]{1,100}$/.test(id) || !subject || /[\r\n]/.test(subject)) {
    throw new Error('Invalid report headers')
  }
  const title = subject.match(/.{1,10}/gu).map(s => '=?UTF-8?B?' + base64(s) + '?=').join('\r\n ')
  const boundary = 'stageone_' + id
  const part = (type, value) => [
    '--' + boundary,
    'Content-Type: text/' + type + '; charset=UTF-8',
    'Content-Transfer-Encoding: base64', '',
    base64(value).match(/.{1,76}/g).join('\r\n')
  ]
  const message = [
    'From: Stage One Education <' + sender + '>',
    'To: ' + reportRecipient,
    'Date: ' + new Date().toUTCString(),
    'Message-ID: <' + id + '@stageoneeducation.com>',
    'Subject: ' + title,
    'MIME-Version: 1.0',
    'Content-Type: multipart/alternative; boundary="' + boundary + '"', '',
    ...part('plain', text), ...part('html', html), '--' + boundary + '--', ''
  ].join('\r\n')
  return base64(message).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

export async function accessToken(auth, send, signal) {
  const response = await send(tokenEndpoint, {
    method: 'POST', redirect: 'manual', signal,
    body: new URLSearchParams({
      grant_type: 'refresh_token', client_id: auth.clientId,
      client_secret: auth.clientSecret, refresh_token: auth.refreshToken
    })
  })
  if (!response.ok) return
  const result = await response.json()
  const granted = result.scope?.split(' ') || []
  const allowed = [sendScope, 'openid', 'email', 'https://www.googleapis.com/auth/userinfo.email']
  if (result.token_type === 'Bearer' && granted.includes(sendScope) && granted.every(s => allowed.includes(s))) {
    return result.access_token
  }
}

// A failure before submission is safe to retry. A timeout after submission
// might mean Gmail already sent it, so the caller must leave it for review.
export async function sendEmail(env, id, message, send = fetch) {
  const auth = credentials(env)
  if (!auth) return false
  const raw = mime(id, message)
  const signal = AbortSignal.timeout(8500)
  let token
  try {
    token = await accessToken(auth, send, signal)
    if (!token) return false
  } catch { return false }
  const response = await send('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST', redirect: 'manual', signal,
    headers: {Authorization: 'Bearer ' + token, 'Content-Type': 'application/json'},
    body: JSON.stringify({raw})
  })
  if (response.status >= 400 && response.status < 500 && response.status !== 408) return false
  if (!response.ok || !(await response.json()).id) throw new Error('Unconfirmed delivery')
  return true
}
