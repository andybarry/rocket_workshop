// Reports require a server secret. Public counting is separately enabled.
import { dayMs, iso, easternDay } from '../src/analytics/report.js'
import { collect } from './counter.js'
import { configuredReport } from './reporting.js'
import { scheduled } from './schedule.js'
import { testEmail } from './test-email.js'
export { readReport } from './reporting.js'

const json = (body, status=200) => Response.json(body, {
  status, headers:{'Cache-Control':'private, no-store'}
})
const date = value => /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && iso(value)===value

export default {
  scheduled,
  async fetch(request,env) {
    const url=new URL(request.url)
    if(request.method==='POST' && !url.search && url.pathname.startsWith('/test-email/')){
      return testEmail(request,env,url.pathname.slice('/test-email/'.length))
    }
    if(env.COLLECTION_ENABLED==='true' && url.pathname==='/events' && !url.search && request.method==='POST'){
      return collect(request,env)
    }
    if (url.pathname!=='/report' || request.method!=='GET') return json({},404)
    if (!env.REPORT_TOKEN || request.headers.get('Authorization')!=='Bearer '+env.REPORT_TOKEN) {
      return json({},401)
    }
    const from=url.searchParams.get('from'), to=url.searchParams.get('to')
    const now=new Date()
    if (!date(from) || !date(to) || from<'2000-01-01' || from>to || to>easternDay(now)
        || Date.parse(to)-Date.parse(from)>1826*dayMs) return json({},400)
    try {
      return json(await configuredReport(env,{from,to},now))
    } catch {
      return json({code:'REPORT_UNAVAILABLE'},503)
    }
  }
}
