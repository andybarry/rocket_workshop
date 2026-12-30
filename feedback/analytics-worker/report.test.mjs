import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import Database from 'better-sqlite3'
import worker, {readReport} from './worker.js'
import { configuredReport } from './reporting.js'
import {collect, increment, summarize} from './counter.js'
import {archiveDays,retentionCutoff} from './archive.js'
import { csvText, dailyAudience, pageAudience, easternClock, previousRange, rangeFor, totals, validateReport } from '../src/analytics/report.js'
import { sampleReport } from '../src/analytics/sample.js'
import { destinationLines } from '../src/analytics/destinations.js'

import { finishDays, reportingClock } from './audience.js'
import { checkStorage } from './storage.js'
import { deliver, weeklyReport } from './mail.js'
import { sender, sendEmail, sendScope, tokenEndpoint } from './gmail.js'

test('all public destination pages have distinct, stable colors regardless of rank',()=>{
  const pages=JSON.parse(readFileSync(new URL('../../jekyll/_data/analytics_pages.json',import.meta.url),'utf8'))
  const names=Object.entries(pages).filter(([path])=>/^\/locations\/.+\/$/.test(path)).map(([,name])=>name)
  const lines=destinationLines(sampleReport(rangeFor('30','2026-12-30')))
  assert.deepEqual(lines.map(row=>row.name).sort(),names.sort())
  assert.equal(new Set(lines.map(row=>row.color)).size,names.length)
  for(const line of lines) assert.equal(line.total,line.values.reduce((n,v)=>n+v,0))
  const denver=destinationLines({series:[],previous:[],groups:{locationViews:{Denver:30}}})[0]
  assert.equal(denver.name,'Denver')
  assert.equal(denver.color,lines.find(row=>row.name==='Denver').color)
})

test('destination trends distinguish unavailable dates from measured dates with zero views',()=>{
  const lines=destinationLines({
    series:[{missing:true},{views:7,groups:{pages:{Home:7}}},{views:8,groups:{locationViews:{Boston:3}}},
      {views:2,groups:{pages:{Boston:2}}},{views:10,groups:{}}],
    previous:[{views:4,groups:{locationViews:{Atlanta:4}}},{missing:true}],
    groups:{locationViews:{Boston:5}}
  })
  assert.deepEqual(lines[0].values,[null,0,3,2,null])
  assert.equal(lines[0].total,5)
  const atlanta=lines.find(row=>row.name==='Atlanta')
  assert.equal(atlanta.total,0)
  assert.deepEqual(atlanta.previous,[4,null])
})

function database() {
  const sqlite = new Database(':memory:')
  sqlite.exec(readFileSync(new URL('schema.sql',import.meta.url),'utf8'))
  return {
    sqlite,
    batch(queries) {
      return sqlite.transaction(()=>queries.map(query=>query.run()))()
    },
    prepare(sql) {
      const query=sqlite.prepare(sql)
      const make=(...args)=>({all:async()=>({results:query.all(...args)}),run:()=>query.run(...args)})
      return {...make(), bind:make}
    }
  }
}

test('Archive keeps five calendar years, rolls up by month and safely retries',async t=>{
  const db=database()
  t.after(()=>db.sqlite.close())
  assert.equal(retentionCutoff(new Date('2032-02-29T02:17:00Z')),'2027-02-28')
  const insert=db.sqlite.prepare('INSERT INTO website_days VALUES(?,?,2,1,1,?,?)')
  for (const [day,views] of [['2024-02-29',8],['2024-03-01',5],['2024-03-02',7],['2024-03-03',4]]) {
    insert.run(day,views,'{"pages":{"Home":1}}',views===5?1:0)
  }
  const now=new Date('2029-03-03T02:17:00Z')
  const daily=()=>db.sqlite.prepare('SELECT day FROM website_days ORDER BY day').pluck().all()
  const months=()=>db.sqlite.prepare('SELECT * FROM website_months ORDER BY month').all()
  db.sqlite.exec("CREATE TRIGGER fail BEFORE INSERT ON website_archive_status BEGIN SELECT RAISE(ABORT,'failed'); END")
  await assert.rejects(archiveDays(db,now),/failed/)
  assert.equal(daily().length,4)
  assert.deepEqual(months(),[])
  db.sqlite.exec('DROP TRIGGER fail')
  await worker.scheduled({scheduledTime:+now},{DB:db})
  await archiveDays(db,now)
  assert.deepEqual(daily(),['2024-03-03'])
  assert.deepEqual(months(),[
    {month:'2024-02',days:1,incomplete:0,views:8,clicks:2,engaged:1,inquiries:1},
    {month:'2024-03',days:2,incomplete:1,views:12,clicks:4,engaged:2,inquiries:2}
  ])
  await archiveDays(db,new Date('2029-03-04T02:17:00Z'))
  const result=await readReport(db,{from:'2029-03-04',to:'2029-03-04'},now)
  assert.equal(result.archive.cutoff,'2024-03-04')
  assert.equal(result.archive.months[0].views,16)
  assert.equal(result.archive.months[0].days,3)
  assert.match(csvText(result),/2024-03.*16/)
  assert.deepEqual(daily(),[])
})

test('Counting is disabled by default and limited to approved public pages',async t=>{
  const DB=database()
  t.after(()=>DB.sqlite.close())
  const env={DB,COLLECTION_ENABLED:'true'}
  const post=async (event,headers={},settings=env)=>{
    const body=JSON.stringify(event)
    const request=new Request('https://example.test/events',{method:'POST',body,headers:{
      Origin:'https://stageoneeducation.com','Content-Length':String(Buffer.byteLength(body)),
      'Content-Type':'text/plain;charset=UTF-8','User-Agent':'Example Android Mobile',...headers
    }})
    return worker.fetch(request,settings)
  }
  const view={kind:'view',page:'/',screen:0,language:'en',source:'Google'}
  assert.equal((await post(view,{},{DB})).status,404)
  for(const page of ['/drone/','/ai-network/human-neural-network.html','/portal','/cad-tutorial/portal.html',
    '/feedback','/robotics-workshop-session.html','/?email=PRIVATE','/private','__proto__'])await post({...view,page})
  for(const headers of [{Origin:'https://ai.stageoneeducation.com'},{DNT:'1'},{'Sec-GPC':'1'},{'Content-Length':'1300'}])await post(view,headers)
  await post({kind:'click',page:'/',place:'Header',action:'PRIVATE'})
  assert.equal(DB.sqlite.prepare('SELECT COUNT(*) AS n FROM website_days').get().n,0)
  assert.equal((await post(view,{Origin:'null'})).headers.get('Access-Control-Allow-Origin'),null)
  const accepted=await post({...view,extra:'PRIVATE',language:'PRIVATE',source:'PRIVATE'})
  assert.equal(accepted.status,204)
  assert.equal(accepted.headers.get('Access-Control-Allow-Origin'),'https://stageoneeducation.com')
  const result=DB.sqlite.prepare('SELECT * FROM website_days').get()
  assert.equal(result.views,1)
  assert.equal(JSON.parse(result.breakdowns).devices.Mobile,1)
  assert(!result.breakdowns.includes('PRIVATE'))
})

test('Daily and rolling counts, small geographic groups, time and inquiries',async t=>{
  const DB=database()
  t.after(()=>DB.sqlite.close())
  const day='2026-01-03'
  const now=new Date(day+'T12:30:00Z')
  const request={headers:new Headers({'User-Agent':'Mozilla Android Chrome Mobile'}),cf:{country:'US',region:'Massachusetts'}}
  const record=(kind,fields={},ago=0)=>{
    const time=new Date(+now-ago*60000)
    const counts=summarize({kind,page:'/ai-workshop.html',...fields},request,time)
    return increment(DB,counts,time)
  }
  for (const minutes of [35,20,8,1]) await record('view',{},minutes)
  await record('timing',{duration:2,depth:4})
  await record('click',{page:'/locations/boston/',target:'/ai-workshop.html',place:'Page body'})
  await record('form',{which:'plan',action:'Accepted'})
  const read=()=>readReport(DB,{from:day,to:day},now)
  const first=await read()
  assert.deepEqual(first.recent,{5:1,15:2,30:3})
  assert.equal(first.groups.states.Other,4)
  assert.equal(first.groups.states.Massachusetts,undefined)
  await record('view')
  await record('view')
  const report=await read()
  assert.deepEqual(report.recent,{5:3,15:4,30:5})
  assert.equal(report.groups.states.Massachusetts,6)
  assert.equal(report.groups.workshopViews['Artificial Intelligence'],6)
  assert.equal(report.groups.depth['100%'],1)
  assert.equal(report.groups.locationInterest['Boston → Artificial Intelligence'],1)
  assert.deepEqual(totals(report.series),{views:6,clicks:1,engaged:1,inquiries:1})
})

test('Range boundaries, comparison and CSV safety',()=>{
  const range=rangeFor('7','2024-03-05')
  assert.deepEqual(range,{from:'2024-02-28',to:'2024-03-05'})
  assert.deepEqual(previousRange(range),{from:'2024-02-21',to:'2024-02-27'})
  const sample=sampleReport(range)
  assert.equal(validateReport(sample,range),false)
  assert.equal(validateReport({...sample,sample:false},range),true)
  assert.equal(validateReport({...sample,sample:false,series:sample.series.slice(1)},range),false)
  const {views}=totals(sample.series)
  for(const key of ['devices','pages','weekdays','hours','countries']) {
    assert.equal(Object.values(sample.groups[key]).reduce((a,b)=>a+b),views)
  }
  assert.equal(sample.groups.pages.Boston,sample.groups.locationViews.Boston)
  sample.groups.pages['=BAD()']=2
  assert.match(csvText(sample),/SAMPLE DATA/)
  assert.match(csvText(sample),/"'=BAD\(\)"/)
})

test('Authenticated read-only report, coverage and optional snapshots', async t=>{
  const DB=database()
  t.after(()=>DB.sqlite.close())
  const env={DB,REPORT_TOKEN:'test-only'}
  const range={from:'2024-04-02',to:'2024-04-04'}
  const call=(r=range, token='test-only', method='GET')=>worker.fetch(
    new Request('https://example.test/report?'+new URLSearchParams(r),
      {method,headers:{Authorization:'Bearer '+token}}),env)
  assert.equal((await call(range,'')).status,401)
  assert.equal((await call(range,'test-only','POST')).status,404)
  assert.equal((await call({...range,from:'2024-02-30'})).status,400)
  assert.equal((await call({...range,from:'2015-01-01'})).status,400)
  const empty=await (await call()).json()
  assert(empty.series.every(day=>day.missing))
  const insert=DB.sqlite.prepare('INSERT INTO website_days (day,views,clicks,engaged,inquiries,breakdowns) VALUES (?,?,?,?,?,?)')
  for(const [day,value] of [['01',4],['02',2],['04',7]]){
    insert.run('2024-04-'+day,value,1,1,0,JSON.stringify({pages:{Home:value},devices:{Desktop:value},unknown:{value:10}}))
  }
  DB.sqlite.prepare('INSERT INTO website_snapshot VALUES (?,?,?)').run('recent',new Date().toISOString(),'{"5":2,"15":4,"30":7}')
  const response=await call()
  assert.equal(response.status,200)
  assert.match(response.headers.get('cache-control'),/no-store/)
  const result=await response.json()
  assert(validateReport(result,range))
  assert.equal(result.partial,true)
  assert.equal(result.series[1].missing,true)
  assert.equal(totals(result.previous).views,4)
  assert.equal(totals(result.series).views,9)
  assert.deepEqual(result.groups,{pages:{Home:9},devices:{Desktop:9}})
  assert.equal(result.recent[5],2)
  DB.sqlite.prepare('UPDATE website_days SET breakdowns=?').run('{"pages":{"Home":-9}}')
  assert.equal((await call()).status,503)
})

function setup(t) {
  const DB=database()
  t.after(()=>DB.sqlite.close())
  return {DB,REPORTING_START_DAY:'2026-01-01',VISITOR_SECRET:'isolated-testing-only-example-key-0001'}
}
const monday='2026-06-08'
const time=monday+'T17:00:00Z'
async function view(env,ip='192.0.2.1',page='/',at=time,headers={}) {
  const body=JSON.stringify({kind:'view',page})
  const request=new Request('https://example.test/events',{method:'POST',body,headers:{
    Origin:'https://stageoneeducation.com','Content-Length':String(Buffer.byteLength(body)),
    'Content-Type':'text/plain;charset=UTF-8','User-Agent':'Windows Chrome TESTPRIVATE',
    ...(ip?{'CF-Connecting-IP':ip}:{}),...headers
  }})
  const response=await collect(request,env,new Date(at))
  assert.equal(response.status,204)
  assert.equal(response.headers.get('Set-Cookie'),null)
}
const reportFor=(env,from=monday,to=from)=>readReport(env.DB,{from,to},new Date(time),env.REPORTING_START_DAY)

test('Independent page and site estimates, capped frequency and daily reset survive compaction',async t=>{
  const env=setup(t)
  const {DB}=env
  const page='/ai-workshop.html'
  for(const [i,n] of [1,2,3,6].entries()) {
    await Promise.all(Array.from({length:n},()=>view(env,'192.0.2.'+(i+1),page)))
  }
  await view(env)
  await view(env,'192.0.2.1',page,'2026-06-09T04:00:00Z')
  const first=await reportFor(env)
  assert.equal(first.series[0].visitors,4)
  assert.equal(first.series[0].views,13)
  assert.deepEqual(pageAudience(first.series)[0],{name:'AI Workshop',views:12,measured:12,buckets:[1,1,1,1],
    viewers:4,average:3,repeats:8})
  assert.equal(dailyAudience((await reportFor(env,monday,'2026-06-09')).series).visitors,5)
  assert(!JSON.stringify(first).includes('bins'))
  for(const table of ['website_days','website_bins','website_snapshot']){
    assert.doesNotMatch(JSON.stringify(DB.sqlite.prepare('SELECT * FROM '+table).all()),/192\.0\.2|TESTPRIVATE|isolated-testing/)
  }
  await finishDays(DB,'2026-06-09')
  await finishDays(DB,'2026-06-09')
  assert.deepEqual((await reportFor(env)).series,first.series)
  assert.deepEqual(DB.sqlite.prepare('SELECT DISTINCT day FROM website_bins').pluck().all(),['2026-06-09'])
  assert.match(csvText(first),/"AI Workshop","12","12","4","8","3","1","1","1","1"/)
  const invalid=structuredClone(first)
  invalid.series[0].frequency.Home=[5,0,0,0]
  assert(!validateReport(invalid,first))
})

test('Shared Wi-Fi and repeated loads both retain all ten views. Unmatched views do not inflate repeats',async t=>{
  const env=setup(t)
  for(let i=0;i<10;i++) {
    await view(env,undefined,'/',time,{'User-Agent':'Windows Chrome/'+i})
    await view(env,undefined,'/ai-workshop.html')
  }
  const report=await reportFor(env)
  assert.equal(report.series[0].visitors,1)
  for (const p of pageAudience(report.series)) {
    assert.deepEqual([p.views,p.viewers,p.repeats,p.average,...p.buckets],[10,1,9,10,0,0,0,1])
  }
  await view(env,'192.0.2.2')
  assert.equal((await reportFor(env)).series[0].visitors,2)
  await view(env,null)
  await view({...env,VISITOR_SECRET:''})
  const missing=await reportFor(env)
  assert.equal(missing.series[0].views,23)
  assert.equal(dailyAudience(missing.series).visitors,null)
  assert.equal(pageAudience(missing.series)[0].repeats,null)
  assert.equal(pageAudience(missing.series)[1].repeats,9)
  for(const headers of [{DNT:'1'},{'Sec-GPC':'1'}]) await view(env,undefined,'/',time,headers)
  assert.equal((await reportFor(env)).series[0].views,23)
})

test('Historical UTC, partial changeover, first Eastern day, Sunday boundary and DST',async t=>{
  const env=setup(t)
  const times=['2025-12-31T23:59:59Z','2026-01-01T00:00:00Z','2026-01-01T04:59:59Z',
    '2026-01-01T05:00:00Z','2026-06-08T03:59:00Z','2026-06-08T04:01:00Z']
  for(const at of times)await view(env,undefined,'/',at)
  const change=await reportFor(env,'2025-12-31','2026-01-01')
  assert.deepEqual(change.series.map(r=>[r.views,r.visitors]),[[1,undefined],[1,1]])
  assert.equal(change.transition.views,2)
  assert.match(csvText(change),/Changeover only/)
  const week=await reportFor(env,'2026-06-07',monday)
  assert.deepEqual(week.series.map(r=>r.views),[1,1])
  assert.deepEqual({...week.groups.hours},{'23:00':1,'00:00':1})
  assert.deepEqual({...week.groups.weekdays},{Sun:1,Mon:1})
  assert.equal(reportingClock(new Date(times[0]),env.REPORTING_START_DAY).hour,'23')
  for(const [at,expected] of [['03-08T06:59','01'],['03-08T07:00','03'],['11-01T05:59','01'],['11-01T06:00','01']])
    assert.equal(easternClock(new Date('2026-'+at+':00Z')).hour,expected)
})

function storageFixture(t) {
  const env=setup(t),{DB}=env
  const insert=DB.sqlite.prepare('INSERT INTO website_days VALUES(?,6,2,3,1,?,0)')
  for(const day of ['2026-03-12','2026-03-13','2026-04-14','2026-05-18','2026-06-01']) {
    insert.run(day,JSON.stringify({audience:{site:[6,1,1,1,0]}}))
  }
  let n=0
  const run=(...mb)=>checkStorage(DB,new Date(Date.parse(time)+n++*3600000),monday,true,async()=>mb.shift()*1e6)
  const state=()=>JSON.parse(DB.sqlite.prepare('SELECT state FROM website_management').pluck().get())
  const months=()=>DB.sqlite.prepare('SELECT * FROM website_months ORDER BY month').all()
  const mail=()=>DB.sqlite.prepare('SELECT * FROM website_mail ORDER BY id').all()
  return {env,DB,run,state,months,mail}
}

test('Threshold crossings, oldest first, continue below 90%, verified visitor totals and exact 80% stop',async t=>{
  const {run,state,months,mail,env}=storageFixture(t)
  await run(399)
  assert.equal(mail().length,0)
  await run(400)
  await run(430)
  assert.equal(mail().length,1)
  await run(450,420)
  assert(state().active)
  assert.deepEqual(months(),[{month:'2026-03',days:2,incomplete:0,views:12,clicks:4,engaged:6,inquiries:2}])
  await run(420,400)
  await run(400)
  assert(!state().active)
  assert.equal(months().length,2)
  assert.equal(mail().length,2)
  assert.match(mail()[1].payload,/2026-03, 2026-04/)
  const report=await reportFor(env)
  assert.equal(report.archive.months[1].visitors,6)
  assert.equal(report.archive.months[1].measured_days,2)
  await run(395)
  await run(475,390)
  assert.equal(mail().length,5)
  for (const row of mail()) assert.deepEqual(JSON.parse(row.payload).to,['workshops@stageoneeducation.com'])
  assert.equal(months().length,3)
  assert.equal((await reportFor(env,'2026-06-01')).series[0].views,6)
})

test('Flat, larger or unknown size pauses subsequent months across checks',async t=>{
  for(const after of [450,470,undefined]){
    const {run,state,months,mail}=storageFixture(t)
    await run(450,after)
    assert(state().paused)
    await run(460,405)
    await run(460,400)
    assert.equal(months().length,1)
    assert.equal(mail().length,2)
  }
})

test('Summary mismatch rolls back before deletion and prevents additional archives',async t=>{
  const {DB,run,state,months}=storageFixture(t)
  DB.sqlite.exec('CREATE TRIGGER damage AFTER INSERT ON website_months BEGIN UPDATE website_months SET views=0; END')
  await run(450,390)
  assert(state().paused)
  assert.equal(months().length,0)
  assert.equal(DB.sqlite.prepare('SELECT count(*) FROM website_days').pluck().get(),5)
})

test('Concurrent checks cannot move a second month and the open month is never selected',async t=>{
  const {DB,run,state,months}=storageFixture(t)
  await Promise.allSettled([run(450,420),run(450,420)])
  assert.equal(months().length,1)
  await run(420,415)
  await run(415,412)
  await run(412)
  assert.match(state().paused,/No completed month/)
  assert.deepEqual(DB.sqlite.prepare('SELECT day FROM website_days').pluck().all(),['2026-06-01'])
})

const auth={account:sender,clientId:'demo.apps.googleusercontent.com',clientSecret:'test-key',refreshToken:'mock-refresh'}
const sending={MAIL_ENABLED:'true',GMAIL_OAUTH:JSON.stringify(auth)}
function grant(init) {
  assert.equal(init.method,'POST')
  assert.equal(init.redirect,'manual')
  assert.deepEqual(Object.fromEntries(init.body),{
    grant_type:'refresh_token',client_id:auth.clientId,client_secret:auth.clientSecret,refresh_token:auth.refreshToken
  })
  return Response.json({access_token:'temporary',token_type:'Bearer',scope:sendScope})
}
function submitted(url,init) {
  assert.equal(url,'https://gmail.googleapis.com/gmail/v1/users/me/messages/send')
  assert.equal(init.headers.Authorization,'Bearer temporary')
  assert.equal(init.redirect,'manual')
  assert.equal(init.method,'POST')
  const {raw}=JSON.parse(init.body)
  assert.match(raw,/^[a-zA-Z0-9_-]+$/)
  const mail=Buffer.from(raw,'base64url').toString()
  const id=mail.match(/Message-ID: <([a-z0-9-]+)@stageoneeducation.com>/)[1]
  const [head,plain,html]=mail.split('--stageone_'+id)
  assert.deepEqual(head.match(/^From: .+$/gm),['From: Stage One Education <workshops@stageoneeducation.com>'])
  assert.doesNotMatch(head,/^(?:Bcc|Cc|Reply-To):/im)
  const to=Array.from(head.matchAll(/^To: (.+)$/gm),m=>m[1])
  assert.deepEqual(to,['workshops@stageoneeducation.com'])
  const subject=Array.from(head.matchAll(/=\?UTF-8\?B\?([^?]+)\?=/g),m=>Buffer.from(m[1],'base64').toString()).join('')
  const decode=s=>Buffer.from(s.split('\r\n\r\n')[1],'base64').toString()
  assert.match(plain,/text\/plain/)
  assert.match(html,/text\/html/)
  return {id,body:{to,subject,text:decode(plain),html:decode(html)}}
}
test('Weekly report uses Feedback numbers, incomplete coverage and a consistent Gmail message ID on quota retries',async t=>{
  const env={...setup(t),...sending,COLLECTION_ENABLED:'true'}
  const original=globalThis.fetch
  t.after(()=>{globalThis.fetch=original})
  const calls=[]
  globalThis.fetch=async(url,init)=>{
    if(url===tokenEndpoint)return grant(init)
    const {id,body}=submitted(url,init)
    calls.push([url,id,body])
    if(calls.length===1)return new Response(null,{status:429})
    return Response.json({id:'stub'})
  }
  await view(env,undefined,'/','2026-06-08T03:59:00Z')
  await view(env,undefined,'/','2026-06-08T03:59:30Z')
  await view(env,undefined,'/','2026-06-08T04:01:00Z')
  const run=at=>worker.scheduled({scheduledTime:Date.parse(at),cron:'0 * * * *'},env)
  await run('2026-06-08T11:00:00Z')
  assert.equal(calls.length,0)
  const prepared=await configuredReport(env,{from:'2026-06-01',to:'2026-06-07'},new Date('2026-06-08T12:00:00Z'))
  await run('2026-06-08T12:00:00Z')
  await run('2026-06-08T13:00:00Z')
  await run('2026-06-08T14:00:00Z')
  assert.equal(calls.length,2)
  assert.deepEqual(calls[1],calls[0])
  const [url,key,payload]=calls[0]
  assert.equal(url,'https://gmail.googleapis.com/gmail/v1/users/me/messages/send')
  assert.equal(key,'weekly-2026-06-01')
  assert.equal(payload.text,weeklyReport(prepared).text)
  assert.match(payload.text,/Storage checked  Jun 8, 7:00 AM ET/)
  assert.match(payload.text,/Visitor estimates  On/)
  assert.match(payload.text,/Missing or partial days  6 of 7/)
  assert.match(payload.text,/Sum of daily visitor estimates  1\nPage views  2/)
  assert.match(payload.text,/Incomplete coverage/)
  assert.doesNotMatch(payload.html,/192\.0\.2|TESTPRIVATE|test-key|<img/)
  assert.equal(env.DB.sqlite.prepare('SELECT payload FROM website_mail').pluck().get(),null)
  await run('2026-11-02T12:00:00Z')
  assert.equal(calls.length,2)
  await run('2026-11-02T13:00:00Z')
  assert.equal(calls[2][1],'weekly-2026-10-26')
})

test('Weekly health uses the latest measurements and highlights storage, quota, archive and email warnings',()=>{
  const report=sampleReport({from:'2026-06-01',to:'2026-06-07'})
  report.updated='2026-06-08T12:00:00.000Z'
  report.storage={checked:'2026-06-08T11:00:00Z',bytes:125e6,enabled:true}
  report.archive={checked:'2026-06-08T06:17:00Z',months:[{month:'2020-06'}]}
  report.estimatesEnabled=true
  report.mail={pending:0,failed:0}
  report.usage={updated:'2026-06-08T11:55:00Z',requests:1200,reads:50000,writes:1500}
  const good=weeklyReport(report)
  for (const output of [good.text,good.html]) {
    assert.match(output,/System Health/)
    assert.match(output,/No alerts/)
    assert.match(output,/125 \/ 500 MB · 25%/)
    assert.match(output,/Jun 8, 2:17 AM ET/)
    assert.match(output,/1,200 \/ 100,000 · 1.2%/)
  }
  assert.match(good.text,/Months archived  1/)
  assert.match(weeklyReport({...report,storage:{...report.storage,bytes:400e6}}).text,/Review needed/)
  assert.match(weeklyReport({...report,usage:{...report.usage,writes:80000}}).text,/Review needed/)
  assert.match(weeklyReport({...report,estimatesEnabled:false}).text,/Review needed/)
  report.mail={pending:3,failed:1}
  assert.match(weeklyReport(report).text,/Email queue  2 waiting · 1 for review/)
  report.storage.paused='Check <storage> & retry'
  const warning=weeklyReport(report)
  assert.match(warning.html,/Paused · Check &lt;storage&gt; &amp; retry/)
  assert.doesNotMatch(warning.html,/<storage>/)
})

test('Missing and stale health readings cannot produce an all-clear or zero storage reading',()=>{
  const report=sampleReport({from:'2026-06-01',to:'2026-06-07'})
  report.updated='2026-06-08T12:00:00Z'
  delete report.usage
  const empty=weeklyReport(report)
  assert.match(empty.text,/System Health · Partial data/)
  for (const key of ['Database storage','Daily usage','Email queue','Last archive check']) {
    assert.ok(empty.text.includes(key+'  Unavailable'))
  }
  report.storage={checked:'2026-06-08T09:00:00Z',bytes:null}
  report.archive={checked:'2026-06-07T06:17:00Z',months:[]}
  report.usage={updated:'2026-06-08T11:00:00Z',megabytes:42}
  const old=weeklyReport(report)
  assert.match(old.text,/System Health · Review needed/)
  assert.match(old.text,/Database storage  Unavailable/)
  assert.match(old.text,/Storage checked  Jun 8, 5:00 AM ET · Stale/)
  assert.match(old.text,/Last archive check  Jun 7, 2:17 AM ET · Stale/)
})

test('Failed token exchange is independent of archiving. Older notices expire without being sent',async t=>{
  const {env,run,months,mail}=storageFixture(t)
  await run(450,392)
  const send=async()=>new Response(null,{status:503})
  await deliver(env,new Date(time),send)
  assert.equal(mail()[0].attempts,0)
  await deliver({...env,...sending},new Date(time),send)
  await deliver({...env,...sending},new Date(+new Date(time)+86400000),send)
  assert.equal(mail()[0].attempts,1)
  assert.equal(months().length,1)
})

test('The first hourly check of a new month waits for aggregation, then retains the exact sum of daily estimates',async t=>{
  const env=setup(t)
  const {DB}=env
  for(const at of ['2026-06-30T03:58:00Z','2026-06-30T03:59:00Z','2026-07-01T03:59:00Z','2026-07-01T04:00:00Z']){
    await view(env,undefined,'/',at)
  }
  const readings=[450e6,450e6,399e6]
  const run=at=>checkStorage(DB,new Date(at),'2026-07-01',true,()=>readings.shift())
  await run('2026-07-01T04:00:00Z')
  assert.equal((await reportFor(env,'2026-06-30')).archive.months.length,0)
  await worker.scheduled({scheduledTime:Date.parse('2026-07-01T06:17:00Z'),cron:'17 6 * * *'},env)
  await run('2026-07-01T07:00:00Z')
  const report=await reportFor(env,'2026-07-01')
  const row=report.archive.months[0]
  assert.deepEqual([row.month,row.days,row.views,row.visitors,row.measured_days],['2026-06',2,3,2,2])
  assert.equal(report.series[0].visitors,1)
  assert.equal(DB.sqlite.prepare('SELECT count(*) FROM website_bins').pluck().get(),2)
})

test('Five-year retention merges later days of the same month and leaves unmeasured days out of visitor totals',async t=>{
  const env=setup(t)
  const {DB}=env
  await view(env)
  await view(env,null,'/','2026-06-09T17:00:00Z')
  await view(env,undefined,'/','2026-06-10T17:00:00Z')
  for(const day of ['09','10','11','11']) {
    await worker.scheduled({scheduledTime:Date.parse('2031-06-'+day+'T06:17:00Z'),cron:'17 6 * * *'},env)
  }
  const report=await reportFor(env)
  const row=report.archive.months[0]
  assert.deepEqual([row.days,row.views,row.visitors,row.measured_days],[3,3,2,2])
  assert.equal(report.series[0].missing,true)
  assert.match(csvText(report),/"2026-06","3","0","2","2","3"/)
})

function surveyJob(t,counts) {
  const env={...setup(t),...sending,FEEDBACK_SUMMARY_ENABLED:'true',FEEDBACK_SUMMARY_TOKEN:'a'.repeat(64)}
  const original=globalThis.fetch
  t.after(()=>{globalThis.fetch=original})
  const state={env,checks:0,mail:[],counts,date:'2026-06-08'}
  globalThis.fetch=async(url,options)=>{
    if(url==='https://input.stageoneeducation.com/api/feedback-summary'){
      state.checks++
      assert.equal(options.headers.Authorization,'Bearer '+env.FEEDBACK_SUMMARY_TOKEN)
      assert.equal(options.redirect,'manual')
      if(state.unavailable)return new Response(null,{status:state.unavailable})
      return Response.json({date:state.date,counts:state.counts})
    }
    if(url===tokenEndpoint)return grant(options)
    state.mail.push(submitted(url,options))
    if(state.retry)return new Response(null,{status:429})
    return Response.json({id:'stub'})
  }
  state.run=at=>worker.scheduled({scheduledTime:Date.parse(at),cron:'0 * * * *'},env)
  return state
}

test('Daily feedback at 8 Eastern sends one counts-only summary and never sends on zero days',async t=>{
  const job=surveyJob(t,{AI:12,Robotics:8,Mechanical:4,Instructor:1,comments:'DO NOT INCLUDE'})
  await job.run('2026-06-09T11:00Z')
  assert.equal(job.checks,0)
  await job.run('2026-06-09T12:00Z')
  await job.run('2026-06-09T12:00Z')
  await job.run('2026-06-09T13:00Z')
  assert.equal(job.checks,1)
  assert.equal(job.mail.length,1)
  const {id,body}=job.mail[0]
  assert.equal(id,'feedback-2026-06-08')
  assert.match(body.subject,/Daily feedback summary.*Jun 8, 2026 ET/)
  assert.match(body.text,/Surveys submitted  25\nArtificial Intelligence  12\nRobotics  8\nMechanical Engineering  4\nInstructor  1/)
  assert.match(body.html,/href="https:\/\/input.stageoneeducation.com\/feedback"/)
  assert.doesNotMatch(body.html+body.text,/System Health/)
  assert.doesNotMatch(JSON.stringify(body),/DO NOT INCLUDE|view=analytics|aaaaaaaaa/)
  job.date='2026-06-09'
  job.counts={AI:0,Robotics:0,Mechanical:0,Instructor:0}
  await job.run('2026-06-10T12:00Z')
  await job.run('2026-06-10T13:00Z')
  assert.equal(job.mail.length,1)
  assert.equal(job.checks,2)
  assert.equal(job.env.DB.sqlite.prepare('SELECT count(*) FROM website_mail').pluck().get(),1)
})

test('One instructor survey triggers a digest alongside Monday reporting in winter',async t=>{
  const job=surveyJob(t,{AI:0,Robotics:0,Mechanical:0,Instructor:1})
  job.date='2026-11-01'
  await job.run('2026-11-02T12:00Z')
  assert.equal(job.checks,0)
  await job.run('2026-11-02T13:00Z')
  await job.run('2026-11-02T14:00Z')
  assert.equal(job.checks,1)
  assert.deepEqual(job.mail.map(m=>m.id).sort(),['feedback-2026-11-01','weekly-2026-10-26'])
  assert.match(job.mail.find(m=>m.id.startsWith('feedback-')).body.text,/Surveys submitted  1\n/)
})

test('Bad counts or dates retry without sending. Delivery retries reuse the same digest and key',async t=>{
  const job=surveyJob(t,{AI:-1,Robotics:0,Mechanical:0,Instructor:0})
  job.unavailable=503
  await assert.rejects(job.run('2026-06-09T12:00Z'),/feedback summary/)
  job.unavailable=302
  await assert.rejects(job.run('2026-06-09T12:00Z'),/feedback summary/)
  job.unavailable=false
  await assert.rejects(job.run('2026-06-09T13:00Z'),/feedback summary/)
  job.counts.AI=1
  job.date='2026-06-07'
  await assert.rejects(job.run('2026-06-09T14:00Z'),/feedback summary/)
  assert.equal(job.mail.length,0)
  job.date='2026-06-08'
  job.retry=true
  await job.run('2026-06-09T15:00Z')
  job.retry=false
  await job.run('2026-06-09T16:00Z')
  await job.run('2026-06-09T17:00Z')
  assert.equal(job.checks,5)
  assert.equal(job.mail.length,2)
  assert.deepEqual(job.mail[0],job.mail[1])
  assert.equal(job.env.DB.sqlite.prepare('SELECT payload FROM website_mail').pluck().get(),null)
})

test('Feedback digest ignores website tracking status but requires enabled mail and a separate secret',async t=>{
  const job=surveyJob(t,{AI:1,Robotics:0,Mechanical:0,Instructor:0})
  const {env}=job
  env.REPORTING_START_DAY=''
  env.MAIL_ENABLED='false'
  await job.run('2026-06-09T12:00Z')
  env.MAIL_ENABLED='true'
  env.FEEDBACK_SUMMARY_ENABLED='false'
  await job.run('2026-06-09T13:00Z')
  env.FEEDBACK_SUMMARY_ENABLED='true'
  env.REPORT_TOKEN=env.FEEDBACK_SUMMARY_TOKEN
  await assert.rejects(job.run('2026-06-09T14:00Z'),/feedback summary/)
  assert.equal(job.checks,0)
  env.REPORT_TOKEN='different'
  await job.run('2026-06-09T15:00Z')
  assert.equal(job.mail.length,1)
})

const selected='analytics?from=2026-06-08&to=2026-06-09'
function testButtons(t) {
  const env={...setup(t),...sending,MAIL_ENABLED:'false',MANUAL_MAIL_ENABLED:'true',TEST_EMAIL_TOKEN:'a'.repeat(64),
    REPORT_TOKEN:'b'.repeat(64),FEEDBACK_SUMMARY_TOKEN:'c'.repeat(64)}
  const original=globalThis.fetch
  const calls=[]
  const summary={date:easternClock(new Date()).day,counts:{AI:3,Robotics:8,Mechanical:2,Instructor:0,comments:'TESTPRIVATE'}}
  t.after(()=>{globalThis.fetch=original})
  globalThis.fetch=async(url,init)=>{
    if(url==='https://input.stageoneeducation.com/api/feedback-summary/today') {
      assert.equal(init.headers.Authorization,'Bearer '+env.FEEDBACK_SUMMARY_TOKEN)
      assert.equal(init.redirect,'manual')
      return Response.json(summary)
    }
    if(url===tokenEndpoint)return grant(init)
    const {id,body}=submitted(url,init)
    calls.push({body,key:id})
    return Response.json({id:'mock-id'})
  }
  const request=(kind,token=env.TEST_EMAIL_TOKEN,props={})=>worker.fetch(
    new Request('https://example.test/email-report/'+kind,{
      method:'POST',headers:{Authorization:'Bearer '+token},...props
    }),env)
  return {env,calls,request,summary}
}

test('Manual reports read only the specified range and today’s totals, with separate cooldowns and no queue',async t=>{
  const {env,calls,request,summary}=testButtons(t)
  await view(env)
  await view(env)
  await view(env,'192.0.2.2','/','2026-06-10T12:00Z')
  const responses=await Promise.all([request('feedback'),request('feedback'),request(selected)])
  assert.deepEqual(responses.map(r=>r.status).sort(),[200,200,429])
  assert.equal(calls.length,2)
  for(const {body,key} of calls){
    assert.doesNotMatch(JSON.stringify(body),/\[TEST\]|Sample data|TESTPRIVATE|192\.0\.2\./i)
    assert.match(key,/^manual-(analytics|feedback)-/)
    if(key.startsWith('manual-analytics')){
      assert.match(body.subject,/Website analytics report.*Jun 8, 2026 – Jun 9, 2026 ET/)
      assert.match(body.text,/System Health/)
      assert.match(body.text,/Sum of daily visitor estimates  1\nPage views  2/)
      assert.match(body.text,/Repeat views on the same page  1 of 2 measured views/)
      assert.match(body.text,/Coverage  1 of 2 days recorded/)
      assert.match(body.text,/Jun 9  Unavailable/)
      assert.doesNotMatch(body.text,/Jun 10  |prior week/)
    } else {
      assert.match(body.text,/Surveys submitted  13\nArtificial Intelligence  3\nRobotics  8/)
      assert.match(body.html,/All workshops since midnight Eastern/)
    }
  }
  for(const table of ['website_mail','website_feedback_check','website_months']){
    assert.equal(env.DB.sqlite.prepare('SELECT count(*) FROM '+table).pluck().get(),0)
  }
  env.DB.sqlite.prepare('UPDATE website_test_mail SET attempted=attempted-61000').run()
  summary.counts={AI:0,Robotics:0,Mechanical:0,Instructor:0}
  assert.equal((await request('feedback')).status,200)
  assert.match(calls[2].body.text,/Surveys submitted  0/)
})

test('A long range summarizes all days without thousands of daily rows',async t=>{
  const {env,calls,request}=testButtons(t)
  await view(env)
  assert.equal((await request('analytics?from=2026-01-01&to=2026-06-30')).status,200)
  assert.match(calls[0].body.text,/Coverage  1 of 181 days recorded/)
  assert.doesNotMatch(calls[0].body.text,/Jun 8  /)
})

test('Unavailable sources never fall back to samples or zeros',async t=>{
  const {env,calls,request,summary}=testButtons(t)
  summary.date='2001-01-01'
  env.DB.sqlite.exec('DROP TABLE website_days')
  for(const kind of ['feedback',selected]){
    const result=await request(kind)
    assert.equal(result.status,503)
    assert.deepEqual(await result.json(),{code:'REPORT_UNAVAILABLE'})
  }
  assert.deepEqual(calls,[])
})

test('No manual, weekly or survey mail can leave while paused even with a connected account',async t=>{
  const {env,calls,request}=testButtons(t)
  for (const value of [undefined,'false']) {
    env.MANUAL_MAIL_ENABLED=value
    for (const kind of [selected,'feedback']) {
      const result=await request(kind)
      assert.equal(result.status,503)
      assert.deepEqual(await result.json(),{code:'NOT_CONFIGURED'})
    }
  }
  env.FEEDBACK_SUMMARY_ENABLED='true'
  await worker.scheduled({scheduledTime:Date.parse('2026-06-08T12:00Z'),cron:'0 * * * *'},env)
  assert.deepEqual(calls,[])
  for (const table of ['website_test_mail','website_mail','website_feedback_check']) {
    assert.equal(env.DB.sqlite.prepare('SELECT count(*) FROM '+table).pluck().get(),0)
  }
})

test('Manual mail rejects website credentials, custom content, unknown reports and missing sender settings',async t=>{
  const {env,calls,request}=testButtons(t)
  for(const key of ['',env.REPORT_TOKEN,env.FEEDBACK_SUMMARY_TOKEN]){
    assert.equal((await request('feedback',key)).status,401)
  }
  assert.equal((await request('storage')).status,400)
  for(const bad of ['analytics','analytics?to=other','feedback?date=2026-01-01',selected+'&from=2026-06-10',
    'analytics?from=2026-02-30&to=2026-06-08','analytics?from=2026-06-08&to=2026-06-07',
    'analytics?from=2000-01-01&to=2026-06-08','analytics?from=2099-01-01&to=2099-01-02']) {
    assert.equal((await request(bad)).status,400)
  }
  assert.equal((await worker.fetch(new Request('https://example.test/test-email/feedback',{method:'POST'}),env)).status,404)
  assert.equal((await request('analytics',undefined,{method:'GET'})).status,404)
  assert.equal((await request('feedback',undefined,{body:'{"to":"other@example.test"}'})).status,400)
  env.GMAIL_OAUTH=''
  assert.equal((await request(selected)).status,503)
  env.TEST_EMAIL_TOKEN=env.REPORT_TOKEN
  assert.equal((await request(selected)).status,401)
  assert.equal(calls.length,0)
})

test('Failed manual mail is not retried on the next schedule, and provider errors stay private',async t=>{
  const {env,request}=testButtons(t)
  globalThis.fetch=async()=>new Response('PRIVATE PROVIDER DETAILS',{status:403})
  const failed=await request(selected)
  assert.equal(failed.status,502)
  assert.deepEqual(await failed.json(),{code:'SEND_FAILED'})
  env.DB.sqlite.prepare('UPDATE website_test_mail SET attempted=attempted-61000').run()
  globalThis.fetch=async(url,init)=>{if(url===tokenEndpoint)return grant(init);throw Error('timeout')}
  const timeout=await request(selected)
  assert.deepEqual(await timeout.json(),{code:'UNCONFIRMED'})
  assert.equal((await request(selected)).status,429)
  assert.equal(env.DB.sqlite.prepare('SELECT count(*) FROM website_mail').pluck().get(),0)
})

test('Gmail uses a fixed recipient, requires matching credentials and rejects header injection',async()=>{
  const payload={subject:'Stage One • Health – June ☀',text:'ü'.repeat(9000),html:'<p>OK</p>',to:['other@example.com']}
  let requests=0
  const send=async(url,init)=>{
    requests++
    if(url===tokenEndpoint)return grant(init)
    const {body}=submitted(url,init)
    assert.deepEqual(body,{...payload,to:['workshops@stageoneeducation.com']})
    return Response.json({id:'accepted'})
  }
  for (const secret of ['','invalid',JSON.stringify({...auth,account:'workshop@stageoneeducation.com'}),
    JSON.stringify({...auth,account:'former-user@stageoneeducation.com'})]) {
    assert.equal(await sendEmail({GMAIL_OAUTH:secret},'demo',payload,send),false)
  }
  await assert.rejects(sendEmail(sending,'demo',{...payload,subject:'ok\r\nBcc: third@example.com'},send))
  assert.equal(requests,0)
  assert.equal(await sendEmail(sending,'demo',payload,send),true)
  // Even a message queued before the change goes only to the current recipient.
  assert.equal(await sendEmail(sending,'queued',{...payload,to:['former-user@stageoneeducation.com']},send),true)
  assert.equal(requests,4)
})

test('Ambiguous Gmail deliveries stop for review even with overlapping schedulers',async t=>{
  const {env,run,mail}=storageFixture(t)
  await run(450,392)
  const workerEnv={...env,...sending}
  let submittedCount=0
  const send=async(url,init)=>{
    if(url===tokenEndpoint)return grant(init)
    submitted(url,init)
    submittedCount++
    throw Error('Timeout after POST')
  }
  const before=mail().length
  assert.ok(before>0)
  await Promise.all([deliver(workerEnv,new Date(time),send),deliver(workerEnv,new Date(time),send)])
  await deliver(workerEnv,new Date(Date.parse(time)+3600000),send)
  assert.equal(submittedCount,before)
  assert.ok(mail().every(row=>row.attempts===8 && !row.sent))
})
