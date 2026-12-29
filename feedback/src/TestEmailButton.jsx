import { useEffect, useRef, useState } from 'react'
import { Mail, X } from 'lucide-react'

const messages = {
  ACCEPTED: 'Gmail accepted the test. Check rkipp@stageoneeducation.com.',
  COOLDOWN: 'A test was just requested. Please wait one minute before trying again.',
  NOT_CONFIGURED: 'Gmail setup is incomplete. Connect the reporting account to enable test emails.',
  UNAUTHORIZED: 'Please sign in again as an administrator.',
  SEND_FAILED: 'The message could not be sent. Check Gmail authorization and sending limits.',
  UNCONFIRMED: 'Delivery could not be confirmed. Check your inbox before trying again.'
}

export default function TestEmailButton({ kind, sessionId }) {
  const [busy, setBusy] = useState(false)
  const [remaining, setRemaining] = useState(0)
  const [notice, setNotice] = useState(null)
  const inFlight = useRef(false)
  const name = kind === 'analytics' ? 'Weekly website report' : 'Daily feedback summary'

  useEffect(() => {
    if (!remaining) return
    const timer = setTimeout(() => setRemaining(n => n - 1), 1000)
    return () => clearTimeout(timer)
  }, [remaining])

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(null), 10000)
    return () => clearTimeout(timer)
  }, [notice])

  async function send() {
    if (inFlight.current || remaining) return
    inFlight.current = true
    setBusy(true)
    setNotice(null)
    let code = 'UNCONFIRMED'
    try {
      const response = await fetch('/api/test-email/' + kind, {
        method: 'POST', headers: { Authorization: 'Bearer ' + sessionId },
        redirect: 'error', signal: AbortSignal.timeout(14000)
      })
      if (response.status === 401 || response.status === 403) code = 'UNAUTHORIZED'
      else {
        const result = await response.json()
        if (Object.hasOwn(messages, result.code) && response.ok === (result.code === 'ACCEPTED')) {
          code = result.code
        }
      }
    } catch { /* An interrupted request may already have reached the provider. */ }
    if (code !== 'NOT_CONFIGURED' && code !== 'UNAUTHORIZED') setRemaining(60)
    setNotice(code)
    setBusy(false)
    inFlight.current = false
  }

  return <>
    <button type="button" className="analytics-entry test-email-btn"
      title={name + ' · Send a sample to rkipp@stageoneeducation.com'}
      onClick={send} disabled={busy || remaining > 0} aria-busy={busy}
      aria-label={busy ? 'Sending…' : remaining ? 'Test again in ' + remaining + 's' : 'Email Report'}>
      <Mail size={14} aria-hidden="true"/>
      <span className="test-email-label">{busy ? 'Sending…' : remaining ?
        <><span>Test again in </span>{remaining}s</> : 'Email Report'}</span>
    </button>
    {notice && <div className="test-email-notice" data-success={notice === 'ACCEPTED'}>
      <div role={notice === 'ACCEPTED' ? 'status' : 'alert'}>
        <strong>{name}</strong>{messages[notice]}
      </div>
      <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss email notification">
        <X size={16} aria-hidden="true"/>
      </button>
    </div>}
  </>
}
