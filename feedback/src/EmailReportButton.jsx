import { useEffect, useRef, useState } from 'react'
import { Mail, X } from 'lucide-react'
import { reportRecipient } from './analytics/recipient'

const messages = {
  ACCEPTED: 'Gmail accepted the report for ' + reportRecipient + '.',
  COOLDOWN: 'A report was just requested. Please wait one minute before trying again.',
  NOT_CONFIGURED: 'Gmail setup is incomplete. Connect the reporting account to enable email reports.',
  REPORT_UNAVAILABLE: 'Live data is unavailable. No report was sent. Please try again later.',
  INVALID_RANGE: 'Choose a valid date range and try again.',
  UNAUTHORIZED: 'Please sign in again as an administrator.',
  SEND_FAILED: 'The message could not be sent. Check Gmail authorization and sending limits.',
  UNCONFIRMED: 'Delivery could not be confirmed. Check your inbox before trying again.'
}

export default function EmailReportButton({ kind, sessionId, range, dateLabel, disabled = false }) {
  const [busy, setBusy] = useState(false)
  const [remaining, setRemaining] = useState(0)
  const [notice, setNotice] = useState(null)
  const inFlight = useRef(false)
  const name = kind === 'analytics' ? 'Website analytics · ' + dateLabel
    : 'Today’s feedback · All workshops · Eastern time'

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
    if (inFlight.current || remaining || disabled) return
    inFlight.current = true
    setBusy(true)
    setNotice(null)
    let code = 'UNCONFIRMED'
    try {
      const query = kind === 'analytics' ? '?' + new URLSearchParams(range) : ''
      const response = await fetch('/api/email-report/' + kind + query, {
        method: 'POST', headers: { Authorization: 'Bearer ' + sessionId },
        redirect: 'error', signal: AbortSignal.timeout(21000)
      })
      if (response.status === 401 || response.status === 403) code = 'UNAUTHORIZED'
      else {
        const result = await response.json()
        if (Object.hasOwn(messages, result.code) && response.ok === (result.code === 'ACCEPTED')) {
          code = result.code
        }
      }
    } catch { /* An interrupted request may already have reached the provider. */ }
    if (!['NOT_CONFIGURED', 'UNAUTHORIZED', 'INVALID_RANGE'].includes(code)) setRemaining(60)
    setNotice({ code, name })
    setBusy(false)
    inFlight.current = false
  }

  return <>
    <button type="button" className="analytics-entry email-report-btn"
      title={name + ' · Send to ' + reportRecipient}
      onClick={send} disabled={disabled || busy || remaining > 0} aria-busy={busy}
      aria-label={busy ? 'Sending…' : remaining ? 'Send again in ' + remaining + 's' : 'Email Report'}>
      <Mail size={14} aria-hidden="true"/>
      <span className="email-report-label">{busy ? 'Sending…' : remaining ?
        <><span>Send again in </span>{remaining}s</> : 'Email Report'}</span>
    </button>
    {notice && <div className="email-report-notice" data-success={notice.code === 'ACCEPTED'}>
      <div role={notice.code === 'ACCEPTED' ? 'status' : 'alert'}>
        <strong>{notice.name}</strong>{messages[notice.code]}
      </div>
      <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss email notification">
        <X size={16} aria-hidden="true"/>
      </button>
    </div>}
  </>
}
