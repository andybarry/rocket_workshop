// Reports require a server secret. Public counting is separately enabled.
import { collect } from './counter.js'
import { configuredReport, reportRange } from './reporting.js'
import { scheduled } from './schedule.js'
import { emailReport } from './email-report.js'
export { readReport } from './reporting.js'

const json = (body, status=200) => Response.json(body, {
  status, headers:{'Cache-Control':'private, no-store'}
})

export default {
  scheduled,
  async fetch(request,env) {
    const url=new URL(request.url)
    if(request.method==='POST' && url.pathname.startsWith('/email-report/')){
      return emailReport(request,env,url)
    }
    if(env.COLLECTION_ENABLED==='true' && url.pathname==='/events' && !url.search && request.method==='POST'){
      return collect(request,env)
    }
    if (url.pathname!=='/report' || request.method!=='GET') return json({},404)
    if (!env.REPORT_TOKEN || request.headers.get('Authorization')!=='Bearer '+env.REPORT_TOKEN) {
      return json({},401)
    }
    const now=new Date()
    const range=reportRange(url.searchParams,now)
    if (!range) return json({},400)
    try {
      return json(await configuredReport(env,range,now))
    } catch {
      return json({code:'REPORT_UNAVAILABLE'},503)
    }
  }
}
