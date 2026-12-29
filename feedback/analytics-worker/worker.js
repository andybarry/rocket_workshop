// Reports require a server secret. Public counting is separately enabled.
import { dayMs, iso, labels, previousRange, shift, trendGroups, validateReport } from '../src/analytics/report.js'
import { collect } from './counter.js'
import { archiveDays } from './archive.js'

const json = (body, status=200) => Response.json(body, {
  status, headers:{'Cache-Control':'private, no-store'}
})
const date = value => /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && iso(value)===value

// Each day is aggregated separately. No visitor-level records are needed.
export async function readReport(db, range, now) {
  const previous = previousRange(range)
  const days = new Map()
  const groups = Object.create(null)
  let partial = false
  // Keep individual D1 results small for long ranges.
  for (let start=previous.from; start<=range.to; start=shift(start,180)) {
    const end = shift(start,179)
    const {results} = await db.prepare(
      'SELECT day,views,clicks,engaged,inquiries,breakdowns,incomplete FROM website_days WHERE day BETWEEN ? AND ?'
    ).bind(start,end<range.to?end:range.to).all()
    for (const row of results) {
      const {day,views,clicks,engaged,inquiries,incomplete} = row
      const breakdowns = JSON.parse(row.breakdowns)
      if (day>=range.from && incomplete) partial=true
      const series = {}
      for (const [name,values] of Object.entries(breakdowns)) {
        if (!Object.hasOwn(labels,name) || name==='terms') continue
        if (trendGroups.includes(name)) series[name]=values
        if (day<range.from) continue
        const counts = groups[name] ??= Object.create(null)
        for (const [key,value] of Object.entries(values)) {
          if (!Number.isSafeInteger(value) || value<0) throw new Error('Invalid count')
          counts[key]=(counts[key]??0)+value
        }
      }
      days.set(day,{date:day,views,clicks,engaged,inquiries,groups:series})
    }
  }
  const series = ({from,to}) => {
    const counts = []
    for (let day=from;day<=to;day=shift(day,1)) counts.push(days.get(day)??{date:day,missing:true})
    return counts
  }
  for (const key of ['states','countries','cities']) {
    const values=groups[key]
    if(!values)continue
    for(const [name,n] of Object.entries(values)) {
      if(name==='Other'||n>=5)continue
      values.Other=(values.Other??0)+n
      delete values[name]
    }
  }
  const report={...range,series:series(range),previous:series(previous),groups,updated:now.toISOString()}
  const status=await db.prepare('SELECT checked,cutoff FROM website_archive_status WHERE id=1').all()
  const months=await db.prepare('SELECT month,days,incomplete,views,clicks,engaged,inquiries FROM website_months ORDER BY month DESC').all()
  report.archive={...status.results[0],months:months.results}
  report.partial=partial || report.series.some(day=>day.missing)
  const snapshots = await db.prepare('SELECT name,as_of,counters FROM website_snapshot').all()
  for (const row of snapshots.results) {
    const age = now.getTime() - Date.parse(row.as_of)
    if (!Number.isFinite(age) || age<0) continue
    const counts = JSON.parse(row.counters)
    if(row.name==='recent' && Object.hasOwn(counts,'5') && age<120000) {
      report.recent = {5:counts[5],15:counts[15],30:counts[30]}
      report.recentUpdated = row.as_of
    } else if(row.name==='recent' && !Object.hasOwn(counts,'5') && age<1800000) {
      const minute=Math.floor(now.getTime()/60000)
      report.recent = {5:0,15:0,30:0}
      for(const [slot,views] of Object.values(counts)){
        for(const n of [5,15,30])if(slot<=minute && minute-slot<n)report.recent[n]+=views
      }
      report.recentUpdated=now.toISOString()
    }
    if (row.name==='usage' && iso(row.as_of)===iso(now)) {
      report.usage={updated:row.as_of}
      for (const key of ['requests','reads','writes','megabytes']) {
        if (counts[key]!=null) report.usage[key]=counts[key]
      }
    }
  }
  if (!validateReport(report,range)) throw new Error('Invalid daily report')
  return report
}

export default {
  async scheduled(controller,env) {
    await archiveDays(env.DB,new Date(controller.scheduledTime))
  },
  async fetch(request,env) {
    const url=new URL(request.url)
    if(env.COLLECTION_ENABLED==='true' && url.pathname==='/events' && !url.search && request.method==='POST'){
      return collect(request,env)
    }
    if (url.pathname!=='/report' || request.method!=='GET') return json({},404)
    if (!env.REPORT_TOKEN || request.headers.get('Authorization')!=='Bearer '+env.REPORT_TOKEN) {
      return json({},401)
    }
    const from=url.searchParams.get('from'), to=url.searchParams.get('to')
    const now=new Date()
    if (!date(from) || !date(to) || from<'2000-01-01' || from>to || to>iso(now)
        || Date.parse(to)-Date.parse(from)>1826*dayMs) return json({},400)
    try {
      return json(await readReport(env.DB,{from,to},now))
    } catch {
      return json({code:'REPORT_UNAVAILABLE'},503)
    }
  }
}
