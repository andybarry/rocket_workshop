import test from 'node:test'
import assert from 'node:assert/strict'
import { authorization, exchange } from './connect-gmail.mjs'
import { sender, sendScope, tokenEndpoint } from '../analytics-worker/gmail.js'

const client = {project_id: 'stageoneed', client_id: 'mock.apps.googleusercontent.com', client_secret: 'example'}
const redirect = 'http://127.0.0.1:9001/'

test('Google setup is limited to the reporting project, account identity and send-only permission', () => {
  assert.throws(() => authorization({...client, project_id: 'other'}, redirect, 'state', 'verifier'))
  const link = new URL(authorization(client, redirect, 'state', 'verifier'))
  assert.equal(link.origin, 'https://accounts.google.com')
  assert.equal(link.searchParams.get('redirect_uri'), redirect)
  assert.equal(link.searchParams.get('scope'), 'openid email ' + sendScope)
  assert.equal(link.searchParams.get('login_hint'), 'workshops@stageoneeducation.com')
  assert.equal(link.searchParams.get('code_challenge_method'), 'S256')
  assert.equal(link.searchParams.get('access_type'), 'offline')
  assert.equal(link.searchParams.get('state'), 'state')
  assert.ok(!link.href.includes('verifier') && !link.href.includes(client.client_secret))
})

function setup({email = sender, verified = true, scope = sendScope, expires} = {}) {
  const request = async (url, init) => {
    if (url === tokenEndpoint) {
      const fields = Object.fromEntries(init.body)
      assert.equal(fields.client_id, client.client_id)
      if (fields.grant_type === 'authorization_code') {
        assert.equal(fields.redirect_uri, redirect)
        assert.equal(fields.code_verifier, 'verifier')
        return Response.json({refresh_token: 'offline', refresh_token_expires_in: expires})
      }
      assert.equal(fields.refresh_token, 'offline')
      return Response.json({access_token: 'temporary', token_type: 'Bearer',
        scope: 'openid https://www.googleapis.com/auth/userinfo.email ' + scope})
    }
    assert.equal(url, 'https://openidconnect.googleapis.com/v1/userinfo')
    assert.equal(init.headers.Authorization, 'Bearer temporary')
    return Response.json({email, email_verified: verified})
  }
  return exchange(client, redirect, 'verifier', 'code', request)
}

test('Identity-only consent explains the missing Gmail checkbox before requesting a refresh', async () => {
  let calls = 0
  await assert.rejects(exchange(client, redirect, 'verifier', 'code', async () => {
    calls++
    return Response.json({scope: 'openid https://www.googleapis.com/auth/userinfo.email'})
  }), /Send email on your behalf/)
  assert.equal(calls, 1)
})

test('Only a refreshed send-only grant for the verified reporting mailbox can be saved', async () => {
  assert.deepEqual(await setup(), {
    account: sender, clientId: client.client_id, clientSecret: client.client_secret, refreshToken: 'offline'
  })
  await assert.rejects(setup({email:'other@example.com'}), /Wrong reporting account/)
  await assert.rejects(setup({email:'former-user@stageoneeducation.com'}), /Wrong reporting account/)
  await assert.rejects(setup({email:'workshop@stageoneeducation.com'}), /Wrong reporting account/)
  await assert.rejects(setup({verified:false}), /Wrong reporting account/)
  await assert.rejects(setup({scope:sendScope+' https://www.googleapis.com/auth/gmail.readonly'}), /send-only/)
  await assert.rejects(setup({scope:'openid'}), /send-only/)
  await assert.rejects(setup({expires:604800}), /lasting offline/)
})
