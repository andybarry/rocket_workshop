import { dayMs, easternDay, iso, labels, previousRange, shift, trendGroups, validateReport } from '../src/analytics/report.js'
import { liveAudience, startDay as configuredStart } from './audience.js'
import { mailReady } from './mail.js'

export function reportRange(params,now) {
  const from=params.get('from'), to=params.get('to')
  const date=value=>/^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && iso(value)===value
  if ([...params].length!==2 || !date(from) || !date(to) || from<'2000-01-01' || from>to ||
      to>easternDay(now) || Date.parse(to)-Date.parse(from)>1826*dayMs) return null
  return {from,to}
}

// The admin dashboard and both kinds of analytics email use the same snapshot.
export async function configuredReport(env,range,now) {
  const report=await readReport(env.DB,range,now,configuredStart(env))
  report.mail.enabled=mailReady(env)
  report.estimatesEnabled=env.COLLECTION_ENABLED==='true' && !!report.startDay &&
    report.startDay<=easternDay(now) && env.VISITOR_SECRET?.length>=32
  return report
}

// Each day is aggregated separately. No visitor-level records are needed.
export async function readReport(db, range, now, startDay=null) {
  const previous = previousRange(range)
  const days = new Map()
  const groups = Object.create(null)
  let partial = false
  // Keep individual D1 results small for long ranges.
  for (let start=previous.from; start<=range.to; start=shift(start,180)) {
    const end = shift(start,179)
    const {results} = await db.prepare(
      `SELECT day,views,clicks,engaged,inquiries,breakdowns,incomplete,
        CASE WHEN json_type(breakdowns,'$.audience') IS NULL THEN ${liveAudience} END AS live
        FROM website_days WHERE day BETWEEN ? AND ?`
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
      const result={date:day,views,clicks,engaged,inquiries,groups:series}
      if (incomplete) result.incomplete=true
      const audience=breakdowns.audience || JSON.parse(row.live||'{}')
      if (!incomplete && audience.site?.[0]===views) {
        result.visitors=audience.site.slice(1).reduce((a,b)=>a+b,0)
      }
      for (const [page,n] of Object.entries(series.pages||{})) {
        if (incomplete || audience[page]?.[0]!==n) continue
        result.frequency??=Object.create(null)
        result.frequency[page]=audience[page].slice(1)
      }
      days.set(day,result)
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
  report.startDay=startDay
  if(startDay && range.from<=startDay && range.to>=startDay){
    const bridge=await db.prepare('SELECT views,clicks,engaged,inquiries FROM website_transition WHERE start_day=?').bind(startDay).all()
    report.transition=bridge.results[0]
  }
  const health=await db.prepare('SELECT state FROM website_management WHERE id=1').all()
  const {bytes,checked,paused,active,enabled}=JSON.parse(health.results[0].state)
  if(checked)report.storage={bytes,checked,paused,active,enabled}
  const mail=await db.prepare(`SELECT count(*) pending,
    count(CASE WHEN attempts>=8 OR created<? THEN 1 END) failed
    FROM website_mail WHERE sent IS NULL`).bind(new Date(+now-23*3600000).toISOString()).all()
  report.mail=mail.results[0]
  const status=await db.prepare('SELECT checked,cutoff FROM website_archive_status WHERE id=1').all()
  const months=await db.prepare('SELECT month,days,incomplete,views,clicks,engaged,inquiries,measured_days,visitors FROM website_months LEFT JOIN website_month_visitors USING(month) ORDER BY month DESC').all()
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
