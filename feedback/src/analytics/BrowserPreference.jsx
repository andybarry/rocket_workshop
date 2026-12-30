import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Monitor, MonitorCheck, RotateCw } from 'lucide-react'
import { dateLabel, easternDay, shift } from './report'

const local = ['localhost', '127.0.0.1'].includes(location.hostname)
const site = local ? 'http://' + location.hostname + ':4000' : 'https://stageoneeducation.com'
const registryKey = 'stageone:feedback-exclusion'

// Only Feedback stores this random reference. The public counter still sees
// just a yes/no preference and never contacts the administrator directory.
async function syncBrowsers(sessionId, status) {
  let key
  const excluded = status === 'excluded'
  if (excluded || status === 'default') {
    key = localStorage.getItem(registryKey)
    if (excluded && !key) {
      key = crypto.randomUUID()
      localStorage.setItem(registryKey, key)
    }
  }
  const response = await fetch('/api/website-analytics/exclusions', {
    method: key ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + sessionId, 'Content-Type': 'application/json' },
    body: key ? JSON.stringify({ key, excluded }) : undefined,
    cache: 'no-store', signal: AbortSignal.timeout(8000)
  })
  if (!response.ok) throw new Error('Browser list unavailable')
  const { browsers } = await response.json()
  if (!Array.isArray(browsers)) throw new Error('Invalid browser list')
  if (key && !excluded && localStorage.getItem(registryKey) === key) localStorage.removeItem(registryKey)
  return browsers
}

export default function BrowserPreference({ sessionId, preview }) {
  const frame = useRef(null)
  const [attempt, retry] = useState(0)
  const [status, setStatus] = useState('checking')
  const [privacySignal, setPrivacySignal] = useState(false)
  const [open, setOpen] = useState(false)
  const [revision, refresh] = useState(0)
  const [directory, setDirectory] = useState({})
  const pending = status === 'checking' || status === 'saving'
  const excluded = status === 'excluded'
  const failed = status === 'unavailable'

  useEffect(() => {
    const target = frame.current
    function receive(event) {
      if (event.origin !== site || event.source !== target.contentWindow ||
          event.data?.type !== 'stageone:preference') return
      const { excluded, privacySignal } = event.data
      setPrivacySignal(privacySignal === true)
      setStatus(typeof excluded !== 'boolean' ? 'unavailable' : excluded ? 'excluded' : 'default')
    }
    window.addEventListener('message', receive)
    target.onload = () => target.contentWindow.postMessage('stageone:read', site)
    target.src = site + '/browser-preference.html'
    return () => {
      window.removeEventListener('message', receive)
      target.onload = null
    }
  }, [attempt])

  useEffect(() => {
    if (!pending) return
    const timer = setTimeout(() => setStatus('unavailable'), 6000)
    return () => clearTimeout(timer)
  }, [pending])

  useEffect(() => {
    if (pending) return
    if (import.meta.env.DEV && preview) {
      const today = easternDay(Date.now())
      const browsers = [
        { id: 1, label: 'Chrome on Windows', confirmed: shift(today, -1) },
        { id: 2, label: 'Safari on macOS', confirmed: shift(today, -3) }
      ]
      if (excluded) browsers.unshift({ id: 3, label: 'Local preview', confirmed: today, current: true })
      setDirectory({ browsers })
      return
    }
    if (!sessionId) return
    let active = true
    setDirectory(previous => ({ ...previous, loading: true }))
    // Serialize registration and removal when several Feedback tabs share a profile.
    const sync = () => syncBrowsers(sessionId, status)
    const request = navigator.locks ? navigator.locks.request(registryKey, sync) : sync()
    request
      .then(browsers => { if (active) setDirectory({ browsers }) })
      .catch(() => { if (active) setDirectory({ error: true }) })
    return () => { active = false }
  }, [sessionId, preview, status, revision, pending, excluded])

  function toggle() {
    if (failed) {
      setStatus('checking')
      retry(n => n + 1)
      return
    }
    setStatus('saving')
    frame.current.contentWindow.postMessage(excluded ? 'stageone:resume' : 'stageone:exclude', site)
  }

  const label = {
    checking: 'Checking…', saving: 'Saving…', unavailable: 'Unconfirmed',
    excluded: 'Excluded', default: privacySignal ? 'Privacy signal' : 'Not excluded'
  }[status]
  let note = excluded
    ? 'Future visits from this browser are excluded from Stage One reports.'
    : 'Skip your own visits in Stage One reports. This setting applies only to this browser.'
  if (privacySignal) note = 'Your browser’s privacy signal already excludes visits, even with this setting off.'
  if (failed) note = 'Couldn’t verify this browser’s setting. Check that the website is available and browser storage is allowed.'

  const { browsers, loading, error } = directory
  return <section className="wa-browser" aria-label="My Browser Activity">
    <iframe hidden ref={frame} title="Stage One browser preference" referrerPolicy="no-referrer" />
    <span className="wa-browser-icon" aria-hidden="true">{excluded ? <MonitorCheck size={19}/> : <Monitor size={19}/>}</span>
    <div className="wa-browser-copy">
      <div className="wa-browser-title">My Browser Activity
        <span role="status" className={'wa-browser-state ' + status}>{label}</span>
        <button type="button" className="wa-browser-toggle" aria-expanded={open} aria-controls="wa-exclusions"
          onClick={() => {
            if (!open) refresh(n => n + 1)
            setOpen(!open)
          }}>
          Excluded browsers{browsers && ' (' + browsers.length + ')'}<ChevronDown size={14} aria-hidden="true"/>
        </button>
      </div>
      <p>{note} {!failed && (local ? 'Local preview only.' : 'Google Analytics is unchanged.')}</p>
    </div>
    <button type="button" className="wa-button" onClick={toggle} disabled={pending}>
      {failed ? <><RotateCw size={14}/>Try Again</> : pending ? label :
        excluded ? (privacySignal ? 'Remove Exclusion' : 'Resume Tracking This Browser') : 'Exclude This Browser'}
    </button>
    <div id="wa-exclusions" className="wa-exclusions" hidden={!open}>
      <div className="wa-exclusions-heading">
        <strong>{preview ? 'Sample exclusions' : 'Browsers excluded in Feedback'}</strong>
        <button type="button" disabled={pending || loading} onClick={() => refresh(n => n + 1)}>
          <RotateCw size={13} aria-hidden="true"/>Refresh list
        </button>
      </div>
      {pending || loading ? <p role="status">Checking exclusions…</p> :
        error ? <p role="alert">Couldn’t sync the list. Your browser setting is separate. Try refreshing the list.</p> :
        browsers?.length ? <>
          <ul>{browsers.map(browser => <li key={browser.id}>
            <span><Monitor size={15} aria-hidden="true"/>{browser.label} · #{browser.id}
              {browser.current && <b className="wa-browser-state excluded">This browser</b>}</span>
            <small>Last confirmed {dateLabel(browser.confirmed, true)}</small>
          </li>)}</ul>
          <p>{preview ? 'These examples are separate from the live list.' :
            'Each browser confirms its setting when an administrator opens Overview. Clearing site data can leave an old entry here.'}</p>
        </> : <p>No browsers have been excluded in Feedback.</p>}
    </div>
  </section>
}
