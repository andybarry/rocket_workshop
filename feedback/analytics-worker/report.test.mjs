import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import Database from 'better-sqlite3'
import worker, {readReport} from './worker.js'
import {increment, summarize} from './counter.js'
import {archiveDays,retentionCutoff} from './archive.js'
import { csvText, previousRange, rangeFor, totals, validateReport } from '../src/analytics/report.js'
import { sampleReport } from '../src/analytics/sample.js'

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
