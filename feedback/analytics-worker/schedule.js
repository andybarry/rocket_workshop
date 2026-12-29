import { easternClock, iso, shift } from '../src/analytics/report.js'
import { finishDays, startDay } from './audience.js'
import { archiveDays } from './archive.js'
import { deliver, enqueue, feedbackSummary, mailReady, weeklyReport } from './mail.js'
import { configuredReport } from './reporting.js'
import { checkStorage } from './storage.js'

async function checkFeedback(env,now,yesterday) {
  const {DB,FEEDBACK_SUMMARY_TOKEN:token}=env
  if (!/^[a-f0-9]{64}$/.test(token||'') || token===env.REPORT_TOKEN) {
    throw new Error('Missing dedicated feedback credential')
  }
  const checked=await DB.prepare('SELECT day FROM website_feedback_check WHERE id=1').all()
  if (checked.results[0]?.day>=yesterday) return
  const response=await fetch('https://input.stageoneeducation.com/api/feedback-summary',{
    headers:{Authorization:'Bearer '+token},redirect:'manual',signal:AbortSignal.timeout(8000)
  })
  if (!response.ok) throw new Error('Feedback unavailable')
  const {date,counts}=await response.json()
  if (date!==yesterday) throw new Error('Wrong feedback date')
  const summary=feedbackSummary(date,counts)
  // Mark completion and enqueue together. The date key deduplicates parallel
  // invocations. A failed read leaves the day available for an hourly retry.
  const check=DB.prepare(`INSERT INTO website_feedback_check(id,day) VALUES(1,?)
    ON CONFLICT(id) DO UPDATE SET day=excluded.day WHERE excluded.day>day`).bind(date)
  if (summary) await DB.batch([enqueue(DB,'feedback-'+date,now,summary),check])
  else await check.run()
}

export async function scheduled(controller,env) {
  const now=new Date(controller.scheduledTime)
  const {day,hour}=easternClock(now), start=startDay(env)
  const today=start && day>=start ? day : iso(now)
  const db=env.DB

  // 06:17 UTC is after local midnight throughout the year. Continue supporting
  // the former nightly schedule while deploying the additive migration.
  if(controller.cron!=='0 * * * *') {
    await finishDays(db,today)
    await archiveDays(db,now,new Date(today))
    return
  }
  const ready=mailReady(env)
  const jobs=[]
  if(ready && env.FEEDBACK_SUMMARY_ENABLED==='true' && Number(hour)>=8) {
    try {
      await checkFeedback(env,now,shift(day,-1))
    } catch { jobs.push('feedback summary') }
  }
  // Prepare the completed week before any capacity-driven rollup. An hourly
  // retry on Monday uses the original period and never requeues a sent report.
  if(ready && start && day>start && new Date(day).getUTCDay()===1 && Number(hour)>=8) {
    const from=shift(day,-7),to=shift(day,-1)
    const id='weekly-'+from
    try {
      const existing=await db.prepare('SELECT id FROM website_mail WHERE id=?').bind(id).all()
      if(!existing.results.length) {
        const report=await configuredReport(env,{from,to},now)
        await enqueue(db,id,now,weeklyReport(report)).run()
      }
    } catch { jobs.push('weekly report') }
  }
  try {
    await checkStorage(db,now,today,env.EARLY_ARCHIVE_ENABLED==='true')
  } catch { jobs.push('storage check') }
  try {
    await deliver(env,now)
  } catch { jobs.push('mail queue') }
  if(jobs.length)throw new Error('Incomplete scheduled work: '+jobs.join(', '))
}
