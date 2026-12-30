import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, readFileSync, unlinkSync } from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import Database from 'better-sqlite3'

const secret='a'.repeat(64)
const dashboardKey='b'.repeat(64)
const manualKey='c'.repeat(64)

async function start(t,at,rows,token=secret,endpoint='http://127.0.0.1') {
  const file=join(tmpdir(),'feedback-summary-'+randomUUID()+'.sqlite')
  const fixture=new Database(file)
  fixture.exec(readFileSync(new URL('../database/schema.sql',import.meta.url),'utf8'))
  for (const type of ['standard','admin']) {
    const password='fixture-'+type
    fixture.prepare('INSERT INTO passwords(password_type,password_plain,password_hash) VALUES(?,?,?)')
      .run(type,password,createHash('sha256').update(password).digest('hex'))
  }
  const archive=fixture.prepare('INSERT INTO feedback_legacy(source_id,workshop_type,form_data,timestamp) VALUES(?,?,?,?)')
  const working=fixture.prepare('INSERT INTO feedback(id,workshop_type,form_data,timestamp) VALUES(?,?,?,?)')
  for(const [i,[kind,time]] of rows.entries()){
    const values=[i+1,kind,'{"date":"01/01/2000","comments":"PRIVATE"}',time]
    archive.run(...values)
    if(i%2===0)working.run(...values) // Other submissions have since been deleted.
  }
  fixture.close()
  const child=spawn(process.execPath,['--input-type=module','-e',
    "Date.now=()=>Date.parse(process.env.TEST_NOW); await import('./server.js')"],{
    cwd:fileURLToPath(new URL('../',import.meta.url)),windowsHide:true,
    env:{...process.env,NODE_ENV:'development',PORT:'0',FEEDBACK_BIND_HOST:'127.0.0.1',
      TEST_NOW:at,FEEDBACK_DB_PATH:file,FEEDBACK_SUMMARY_TOKEN:token,
      WEBSITE_ANALYTICS_TOKEN:dashboardKey,WEBSITE_ANALYTICS_URL:endpoint,TEST_EMAIL_TOKEN:manualKey}
  })
  t.after(async()=>{
    if(child.exitCode===null && child.signalCode===null) {
      const stopped=once(child,'exit')
      child.kill()
      await stopped
    }
    for(const suffix of ['','-wal','-shm','.exclusions.sqlite'])if(existsSync(file+suffix))unlinkSync(file+suffix)
  })
  const port=await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('Feedback startup timed out')),8000)
    child.once('exit',()=>{clearTimeout(timer);reject(Error('Feedback stopped'))})
    child.once('error',reject)
    let log=''
    child.stdout.on('data',data=>{
      log+=data
      const match=log.match(/Feedback server running on http:\/\/localhost:(\d+)\r?\n/)
      if(match){clearTimeout(timer);resolve(match[1])}
    })
  })
  return (key=secret,path='/api/feedback-summary',options={})=>fetch('http://127.0.0.1:'+port+path,{
    ...options,headers:{...(key?{Authorization:'Bearer '+key}:{}),...options.headers}
  })
}

test('only admins can sync browser exclusions, with distinct profiles and no raw identifiers in the list',async t=>{
  const call=await start(t,'2026-12-31T02:00:00Z',[])
  const login=async role=>(await (await call('','/api/auth/login',{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:'fixture-'+role})
  })).json()).sessionId
  const admin=await login('admin'), other=await login('standard')
  const path='/api/website-analytics/exclusions'
  const update=(session,key,excluded,agent='Windows Chrome/123.0 PRIVATE')=>call(session,path,{
    method:'POST',headers:{'Content-Type':'application/json','User-Agent':agent},body:JSON.stringify({key,excluded})
  })
  const first=randomUUID(),second=randomUUID()
  for(const [role,status] of [['',401],[other,403]]){
    assert.equal((await call(role,path)).status,status)
    assert.equal((await update(role,first,true)).status,status)
  }
  assert.equal((await update(admin,'bad',true)).status,400)
  assert.equal((await update(admin,first,'false')).status,400)
  assert.deepEqual((await (await call(admin,path)).json()).browsers,[])
  const result=await update(admin,first,true)
  assert.match(result.headers.get('cache-control'),/no-store/)
  const row={id:1,label:'Chrome on Windows',confirmed:'2026-12-30',current:true}
  assert.deepEqual(await result.json(),{browsers:[row]})
  assert.deepEqual(await (await update(admin,first,true)).json(),{browsers:[row]})
  const two=await (await update(admin,second,true)).json()
  assert.deepEqual(two.browsers,[{...row,current:false},{...row,id:2}])
  const shared=await (await call(admin,path)).json()
  assert.deepEqual(shared.browsers,[1,2].map(id=>({...row,id,current:false})))
  assert.deepEqual((await (await update(admin,first,false)).json()).browsers,[{...row,id:2,current:false}])
  assert.deepEqual((await (await update(admin,second,false)).json()).browsers,[])
})

test('Spring: only original surveys in the 23-hour Eastern day appear, and only totals leave Feedback',async t=>{
  const get=await start(t,'2026-03-09T12:00:00Z',[
    ['AI','2026-03-08T04:59:59.999Z'],['Robotics','2026-03-08T05:00:00.000Z'],
    ['Instructor','2026-03-08T07:05:00.000Z'],['AI','2026-03-09T03:59:59.999Z'],
    ['Mechanical','2026-03-09T04:00:00.000Z']
  ])
  assert.equal((await get('')).status,401)
  assert.equal((await get(dashboardKey)).status,401)
  assert.equal((await get(secret,'/api/feedback')).status,401)
  const response=await get(secret,'/api/feedback-summary?date=2000-01-01')
  assert.equal(response.status,200)
  assert.match(response.headers.get('cache-control'),/no-store/)
  assert.deepEqual(await response.json(),{date:'2026-03-08',counts:{AI:1,Robotics:1,Mechanical:0,Instructor:1}})
})

test('Autumn: both occurrences of 1:30 a.m. and the last minute of a 25-hour day count',async t=>{
  const get=await start(t,'2026-11-02T13:00:00Z',[
    ['AI','2026-11-01T03:59:59.999Z'],['Mechanical','2026-11-01T04:00:00.000Z'],
    ['AI','2026-11-01T05:30:00.000Z'],['AI','2026-11-01T06:30:00.000Z'],
    ['Instructor','2026-11-02T04:59:59.999Z'],['Instructor','2026-11-02T05:00:00.000Z']
  ])
  assert.deepEqual(await (await get()).json(),{date:'2026-11-01',counts:{AI:2,Robotics:0,Mechanical:1,Instructor:1}})
})

test('Empty days report zero counts across the year boundary',async t=>{
  const get=await start(t,'2027-01-01T13:00:00Z',[])
  assert.deepEqual(await (await get()).json(),{date:'2026-12-31',counts:{AI:0,Robotics:0,Mechanical:0,Instructor:0}})
})

test('Today is Eastern midnight through now, across workshops, without responses or future rows',async t=>{
  const get=await start(t,'2026-11-02T01:00:00Z',[
    ['Mechanical','2026-11-01T03:59:59.999Z'],['AI','2026-11-01T04:00:00.000Z'],
    ['Robotics','2026-11-01T05:30:00.000Z'],['Robotics','2026-11-01T06:30:00.000Z'],
    ['Instructor','2026-11-02T01:00:00.000Z'],['Instructor','2026-11-02T01:00:00.001Z']
  ])
  const path='/api/feedback-summary/today'
  for(const key of ['',manualKey,dashboardKey]) assert.equal((await get(key,path)).status,401)
  const response=await get(secret,path)
  assert.match(response.headers.get('cache-control'),/no-store/)
  assert.deepEqual(await response.json(),{date:'2026-11-01',counts:{AI:1,Robotics:2,Mechanical:0,Instructor:1}})
})

test('Only an admin can request a live report and only the analytics range is forwarded',async t=>{
  const calls=[]
  const worker=createServer((req,res)=>{
    calls.push([req.method,req.url,req.headers.authorization])
    const failure=calls.length===3
    res.writeHead(failure?503:200,{'Content-Type':'application/json'})
    res.end(JSON.stringify({code:failure?'REPORT_UNAVAILABLE':'ACCEPTED',private:'hidden'}))
  })
  worker.listen(0,'127.0.0.1')
  await once(worker,'listening')
  t.after(()=>worker.close())
  const call=await start(t,'2026-11-02T01:00:00Z',[],secret,'http://127.0.0.1:'+worker.address().port)
  const login=async role=>(await (await call('','/api/auth/login',{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:'fixture-'+role})
  })).json()).sessionId
  const post=(key,kind,options={})=>call(key,'/api/email-report/'+kind,{method:'POST',...options})
  const admin=await login('admin')
  assert.equal((await post('','feedback')).status,401)
  assert.equal((await post(await login('standard'),'feedback')).status,403)
  const selected='analytics?from=2026-10-03&to=2026-11-01'
  for(const kind of ['unknown','feedback?to=other','analytics',selected+'&from=2026-09-01',
    'analytics?from=2026-09-31&to=2026-10-31','analytics?from=2026-11-01&to=2026-11-02']){
    assert.equal((await post(admin,kind)).status,400)
  }
  assert.equal((await post(admin,'feedback',{body:'{"counts":{}}'})).status,400)
  assert.equal(calls.length,0)
  for(const kind of ['feedback',selected]){
    const result=await post(admin,kind)
    assert.deepEqual(await result.json(),{code:'ACCEPTED'})
    assert.deepEqual(calls.at(-1),['POST','/email-report/'+kind,'Bearer '+manualKey])
  }
  const failed=await post(admin,'feedback')
  assert.equal(failed.status,503)
  assert.deepEqual(await failed.json(),{code:'REPORT_UNAVAILABLE'})
})

test('Disabled or reused credentials leave the aggregate endpoint closed',async t=>{
  for(const token of ['',dashboardKey]){
    const get=await start(t,'2027-01-01T13:00:00Z',[],token)
    assert.equal((await get(token)).status,404)
  }
})
