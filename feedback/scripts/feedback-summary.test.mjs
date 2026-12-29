import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, readFileSync, unlinkSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import Database from 'better-sqlite3'

const secret='a'.repeat(64)
const dashboardKey='b'.repeat(64)

async function start(t,at,rows,token=secret) {
  const file=join(tmpdir(),'feedback-summary-'+randomUUID()+'.sqlite')
  const fixture=new Database(file)
  fixture.exec(readFileSync(new URL('../database/schema.sql',import.meta.url),'utf8'))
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
      WEBSITE_ANALYTICS_TOKEN:dashboardKey,WEBSITE_ANALYTICS_URL:'http://127.0.0.1'}
  })
  t.after(async()=>{
    if(child.exitCode===null && child.signalCode===null) {
      const stopped=once(child,'exit')
      child.kill()
      await stopped
    }
    for(const suffix of ['','-wal','-shm'])if(existsSync(file+suffix))unlinkSync(file+suffix)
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
  return (key=secret,path='/api/feedback-summary')=>fetch('http://127.0.0.1:'+port+path,{
    headers:key?{Authorization:'Bearer '+key}:{}
  })
}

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

test('Disabled or reused credentials leave the aggregate endpoint closed',async t=>{
  for(const token of ['',dashboardKey]){
    const get=await start(t,'2027-01-01T13:00:00Z',[],token)
    assert.equal((await get(token)).status,404)
  }
})
