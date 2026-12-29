import { dailyAudience, dailyQuotas, dateLabel, estimateNote, fmt, pageAudience, pct, storageLimitMB, totals } from '../src/analytics/report.js'

const inbox='rkipp@stageoneeducation.com'
const dashboard='https://input.stageoneeducation.com/feedback?view=analytics'
const escape=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')

function message(title,subtitle,fields,note,{url=dashboard,linkLabel='Open Website Analytics',health}={}) {
  const lines=items=>items.map(([k,v])=>k+'  '+v)
  const rows=items=>items.map(([k,v])=>`<tr><th scope="row" style="padding:11px 0;text-align:left;border-bottom:1px solid #e2e8f0;font-weight:400">${escape(k)}</th><td style="text-align:right;padding:11px 0 11px 10px;border-bottom:1px solid #e2e8f0;font-weight:600">${escape(v)}</td></tr>`).join('')
  const status=health?['','System Health · '+health.status,...lines(health.fields)]:[]
  const text=[title,subtitle,'',...lines(fields),...status,'',note,'',url].join('\n')
  const html=`<div style="background:#f3f6fa;padding:20px 8px;font:15px/1.5 Arial,sans-serif;color:#20314b">
  <div style="max-width:560px;margin:auto;background:white;border-radius:12px;overflow:hidden">
  <div style="background:#dd471e;color:white;padding:22px 26px">
    <div style="font-size:12px;letter-spacing:1.4px">STAGE ONE EDUCATION</div>
    <h1 style="font-size:23px;margin:6px 0 2px">${escape(title)}</h1>${escape(subtitle)}
  </div><div style="padding:18px 26px 26px">
  <table style="width:100%;border-collapse:collapse;font:14px Arial,sans-serif;color:#20314b">
    ${rows(fields)}
    ${health?`<tr><th colspan="2" style="padding:22px 0 8px;text-align:left;font-size:17px">System Health
      <span style="display:inline-block;margin-left:6px;padding:4px 8px;background:${health.background};color:${health.color};border-radius:4px;font-size:12px">${health.status}</span>
    </th></tr>${rows(health.fields)}`:''}
  </table>
  <p style="font-size:13px;color:#475775;margin:18px 0">${escape(note)}</p>
  <a style="color:#195aa5;font-weight:bold" href="${url}">${linkLabel} &rarr;</a>
  </div></div></div>`
  return {to:[inbox],subject:'Stage One • '+title+' • '+subtitle,html,text}
}

export function feedbackSummary(day,counts) {
  const types={AI:'Artificial Intelligence',Robotics:'Robotics',Mechanical:'Mechanical Engineering',Instructor:'Instructor'}
  const fields=[]
  let total=0
  for (const [type,label] of Object.entries(types)) {
    const n=counts?.[type]
    if (!Number.isSafeInteger(n) || n<0) throw new Error('Invalid submission counts')
    total+=n
    fields.push([label,fmt(n)])
  }
  if (!total) return null
  return message('Daily feedback summary',dateLabel(day,true)+' ET',
    [['Surveys submitted',fmt(total)],...fields],
    'This summary covers the previous calendar day in Eastern time. Sign in to Feedback to review responses.',
    {url:'https://input.stageoneeducation.com/feedback',linkLabel:'Open Feedback'})
}

const easternStamp=new Intl.DateTimeFormat('en-US',{
  timeZone:'America/New_York',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'
})

// System health is a snapshot when the report is prepared, separate from
// the prior week's traffic. Never treat a missing reading as zero usage.
function systemHealth({storage,archive,usage,mail,updated,estimatesEnabled,series}) {
  const unavailable='Unavailable'
  const ageHours=value=>(Date.parse(updated)-Date.parse(value))/3600000
  const stamp=(value,maxAge)=>{
    const age=ageHours(value)
    if(!Number.isFinite(age)||age<0)return unavailable
    return easternStamp.format(Date.parse(value))+' ET'+(age>maxAge?' · Stale':'')
  }
  const mb=storage ? (storage.bytes==null?null:storage.bytes/1e6) : usage?.megabytes
  const checked=storage?storage.checked:usage?.updated
  const quotaData=dailyQuotas.some(([key])=>usage?.[key]!=null)
  const issues=series.filter(day=>day.missing||day.incomplete).length
  const onOff=value=>value==null?unavailable:value?'On':'Off'
  const fields=[
    ['Database storage',mb==null?unavailable:fmt(Number(mb.toFixed(2)))+' / '+storageLimitMB+' MB · '+pct(mb,storageLimitMB)],
    ['Storage checked',stamp(checked,2)],
    ['Early archiving',storage?.paused?'Paused · '+storage.paused:storage?.active?'In progress':onOff(storage?.enabled)],
    ['Last archive check',stamp(archive?.checked,26)],
    ['Months archived',archive?.months?fmt(archive.months.length):unavailable],
    ['Visitor estimates',onOff(estimatesEnabled)],
    ['Missing or partial days',fmt(issues)+' of '+series.length],
    ['Email queue',mail?.pending==null||mail.failed==null?unavailable:mail.pending===0?'Empty':
      fmt(mail.pending-mail.failed)+' waiting · '+fmt(mail.failed)+' for review']
  ]
  if(quotaData) {
    fields.push(['Daily usage · resets at midnight UTC',stamp(usage.updated,2)])
    for(const [key,label,limit] of dailyQuotas) {
      const n=usage[key]
      fields.push([label,n==null?unavailable:fmt(n)+' / '+fmt(limit)+' · '+pct(n,limit)])
    }
  } else fields.push(['Daily usage',unavailable])
  const warning=storage?.paused || mb>=storageLimitMB*.8 || mail?.failed>0 || estimatesEnabled===false ||
    issues>0 || ageHours(archive?.checked)>26 || ageHours(checked)>2 ||
    dailyQuotas.some(([key,,limit])=>usage?.[key]>=limit*.8)
  const partial=series.some(day=>day.visitors==null) ||
    fields.some(([,value])=>value===unavailable||value.endsWith(' · Stale'))
  if(warning)return {fields,status:'Review needed',background:'#fff0df',color:'#923b10'}
  if(partial)return {fields,status:'Partial data',background:'#edf2f8',color:'#425675'}
  return {fields,status:'No alerts',background:'#def6ec',color:'#106249'}
}

export function weeklyReport(report) {
  const {series,previous,from,to}=report
  const {visitors,days}=dailyAudience(series)
  const prior=dailyAudience(previous)
  const {views,inquiries}=totals(series)
  const pages=pageAudience(series)
  const usable=series.filter(r=>!r.missing).length
  const mixed=report.startDay && from<report.startDay
  const compare=(!report.startDay || previous[0]?.date>=report.startDay) && !report.partial && previous.length===7 && previous.every(r=>!r.missing&&!r.incomplete)
  const delta=(n,before)=>fmt(n)+(before==null?'':' ('+(n>before?'+':'')+fmt(n-before)+' vs prior week)')
  const repeats=pages.reduce((n,p)=>n+(p.repeats||0),0)
  const measured=pages.reduce((n,p)=>n+p.measured,0)
  const fields=[
    ['Sum of daily visitor estimates',days?delta(visitors,compare&&days===7&&prior.days===7?prior.visitors:null):'Unavailable'],
    ['Page views',usable?delta(views,compare?totals(previous).views:null):'Unavailable'],
    ['Repeat views on the same page',measured?fmt(repeats)+' of '+fmt(measured)+' measured views':'Unavailable'],
    ['Workshop inquiries',usable?fmt(inquiries):'Unavailable'],
    ['Coverage',fmt(usable)+' of 7 days recorded · '+days+' with estimates'],
    ...series.map(r=>[dateLabel(r.date),r.missing?'Unavailable':
      (r.visitors==null?'No estimate':fmt(r.visitors)+' est. visitors')+' · '+fmt(r.views)+' views'+(r.incomplete?' (partial)':'')]),
    ...pages.slice(0,3).map((p,i)=>['Top page '+(i+1)+' · '+p.name,fmt(p.views)+' views'])
  ]
  const missing=report.partial || days<7 ? 'Incomplete coverage. Missing counts are excluded. ' : ''
  const change=mixed?'Eastern reporting starts '+dateLabel(report.startDay,true)+'. Earlier dates use UTC. The transition interval is listed separately in Feedback. ':''
  return message('Weekly website report',dateLabel(from,true)+' – '+dateLabel(to,true)+(mixed?' UTC / ET':' ET'),fields,
    change+missing+'Returning visitors count once each day. '+estimateNote+' Blocked visits can be missing.',
    {health:systemHealth(report)})
}

export function storageMessage(level,state) {
  const size=n=>n==null?'Unavailable':(n/1e6).toFixed(2)+' MB ('+(n/5e6).toFixed(2)+'%)'
  if (level!==90) return message(level===95?'Urgent storage warning':'Storage warning',level+'% threshold',
    [['Database usage',size(state.bytes)],['Storage limit','500 MB']],
    state.paused?'Automatic archiving is paused. '+state.paused:
      'At 90%, the counter summarizes completed months until usage reaches 80% or less, or a safeguard stops the run.')
  return message('90% storage archive summary',state.paused?'Review required':'Target reached',[
    ['Before',size(state.before)],['After',size(state.bytes)],
    ['Months summarized',state.months.join(', ')||'None'],
    ['At or below 80%',state.bytes==null?'Unknown':state.bytes<=400e6?'Yes':'No']
  ],state.paused||'The current month remains intact. Monthly totals are available in Feedback.')
}

export const senderReady=env=>!!env.RESEND_API_KEY &&
  /^[a-z0-9._+-]+@[a-z0-9-]+\.stageoneeducation\.com$/i.test(env.RESEND_FROM||'')
export const mailReady=env=>env.MAIL_ENABLED==='true' && senderReady(env)

// Always use the configured sender and a single fixed recipient. Neither
// scheduled messages nor manual tests can override these through the payload.
export async function sendEmail(env,id,{html,text,subject},send=fetch) {
  const response=await send('https://api.resend.com/emails',{
    method:'POST',redirect:'manual',signal:AbortSignal.timeout(8000),
    headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':id},
    body:JSON.stringify({from:env.RESEND_FROM,to:[inbox],subject,html,text})
  })
  return response.ok && !!(await response.json()).id
}

export function enqueue(db,id,now,content) {
  return db.prepare('INSERT OR IGNORE INTO website_mail(id,created,payload) VALUES(?,?,?)')
    .bind(id,now.toISOString(),JSON.stringify(content))
}

// Keep the exact payload and the same provider key across retries. Bound retries
// to less than Resend's 24-hour idempotency window, including ambiguous timeouts.
export async function deliver(env,now,send=fetch) {
  if (!mailReady(env)) return
  const {DB}=env
  const cutoff=new Date(+now-23*3600000).toISOString()
  const {results}=await DB.prepare(`SELECT id,payload FROM website_mail
    WHERE sent IS NULL AND created>=? AND attempts<8 ORDER BY created LIMIT 4`).bind(cutoff).all()
  for (const {id,payload} of results) {
    await DB.prepare('UPDATE website_mail SET attempts=attempts+1 WHERE id=? AND sent IS NULL').bind(id).run()
    try {
      if(await sendEmail(env,id,JSON.parse(payload),send)) {
        await DB.prepare('UPDATE website_mail SET sent=?,payload=NULL WHERE id=?').bind(now.toISOString(),id).run()
      }
    } catch { /* Leave queued. Never log credentials or provider responses. */ }
  }
}
