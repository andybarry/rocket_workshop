import { easternClock, iso } from '../src/analytics/report.js'

export function startDay(env) {
  const date=env.REPORTING_START_DAY
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) && iso(date)===date ? date : null
}

export function reportingClock(now, start) {
  const day=iso(now)
  if (!start || day<start) return {day,hour:dayHour(now)}
  const clock=easternClock(now)
  return clock.day<start ? {day:start,transition:true} : {...clock,eastern:true}
}
const dayHour=now=>String(now.getUTCHours()).padStart(2,'0')

// Each scope gets 1,024 shards of 512 single-digit counters. Allocate only
// shards in use. Digest bits select a counter, never a visitor record. Each scope
// and calendar day uses an independent input to avoid a shared visitor key.
// Small shards avoid SQLite overflow pages on the composite primary key.
const width=512
const shards=1024
const blank='0'.repeat(width)
const encode=new TextEncoder()
const upsert=`INSERT INTO website_bins(day,scope,shard,bins,matched,singles,doubles,triples,frequent)
  VALUES (?,?,?,?,1,1,0,0,0) ON CONFLICT(day,scope,shard) DO UPDATE SET
  matched=matched+1,
  singles=singles+CASE substr(bins,?,1) WHEN '0' THEN 1 WHEN '1' THEN -1 ELSE 0 END,
  doubles=doubles+CASE substr(bins,?,1) WHEN '1' THEN 1 WHEN '2' THEN -1 ELSE 0 END,
  triples=triples+CASE substr(bins,?,1) WHEN '2' THEN 1 WHEN '3' THEN -1 ELSE 0 END,
  frequent=frequent+(substr(bins,?,1)='3'),
  bins=substr(bins,1,?) || min(4,substr(bins,?,1)+1) || substr(bins,?)`

export async function visitorCounters(env,request,day,page,{device,browser}) {
  const address=request.headers.get('CF-Connecting-IP')
  if (!address || !env.VISITOR_SECRET || env.VISITOR_SECRET.length<32) return []
  const key=await crypto.subtle.importKey('raw',encode.encode(env.VISITOR_SECRET),
    {name:'HMAC',hash:'SHA-256'},false,['sign'])
  return Promise.all(['site',page].map(async scope=>{
    const input=encode.encode(JSON.stringify([day,scope,address,device,browser]))
    const digest=await crypto.subtle.sign('HMAC',key,input)
    const slot=new DataView(digest).getUint32(0)
    const shard=Math.floor(slot/width)%shards, index=slot%width, pos=index+1
    const initial=blank.slice(0,index)+'1'+blank.slice(pos)
    return env.DB.prepare(upsert).bind(day,scope,shard,initial,pos,pos,pos,pos,index,pos,pos+1)
  }))
}

// Correlated subquery reads only the active day's shards. Use the identical
// calculation for on-demand reports and the permanent daily totals.
export const liveAudience=`(SELECT json_group_object(scope,json_array(n,a,b,c,d)) FROM (
  SELECT scope,sum(matched) n,sum(singles) a,sum(doubles) b,sum(triples) c,sum(frequent) d
    FROM website_bins WHERE day=website_days.day GROUP BY scope))`

export function finishDays(db,today) {
  return db.batch([
    db.prepare(`UPDATE website_days SET breakdowns=json_set(breakdowns,'$.audience',json(${liveAudience}))
      WHERE day IN (SELECT DISTINCT day FROM website_bins WHERE day < ?)`).bind(today),
    db.prepare('DELETE FROM website_bins WHERE day < ?').bind(today)
  ])
}
