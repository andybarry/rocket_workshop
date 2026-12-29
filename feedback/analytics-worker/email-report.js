import { easternDay } from '../src/analytics/report.js'
import { loadFeedbackSummary, websiteReport } from './mail.js'
import { configuredReport, reportRange } from './reporting.js'
import { senderReady, sendEmail } from './gmail.js'

export async function emailReport(request,env,url,now=new Date()) {
  const kind=url.pathname.slice('/email-report/'.length)
  const reply=(code,status)=>Response.json({code},{status,headers:{'Cache-Control':'private, no-store'}})
  const token=env.TEST_EMAIL_TOKEN
  if(!/^[a-f0-9]{64}$/.test(token||'') || token===env.REPORT_TOKEN || token===env.FEEDBACK_SUMMARY_TOKEN ||
      request.headers.get('Authorization')!=='Bearer '+token) return reply('UNAUTHORIZED',401)
  // A zero-length POST may have a readable but empty stream in Workers.
  if(!['feedback','analytics'].includes(kind) || (request.body && !(await request.body.getReader().read()).done)) {
    return reply('INVALID_REQUEST',400)
  }
  const range=kind==='analytics'?reportRange(url.searchParams,now):null
  if ((kind==='analytics' && !range) || (kind==='feedback' && url.search)) return reply('INVALID_REQUEST',400)
  // Connecting a mailbox alone must never enable the Email Report buttons.
  if(env.MANUAL_MAIL_ENABLED!=='true' || !senderReady(env))return reply('NOT_CONFIGURED',503)

  // The atomic claim also protects against duplicate clicks from different
  // browser tabs or servers. No manual message will be retried by the cron.
  try {
    const result=await env.DB.prepare(`INSERT INTO website_test_mail(kind,attempted) VALUES (?,?)
      ON CONFLICT(kind) DO UPDATE SET attempted=excluded.attempted
      WHERE attempted<=excluded.attempted-60000`).bind(kind,now.getTime()).run()
    if((result.meta?.changes??result.changes)!==1)return reply('COOLDOWN',429)
  } catch {
    return reply('REPORT_UNAVAILABLE',503)
  }

  let message
  try {
    message=kind==='analytics'
      ? websiteReport(await configuredReport(env,range,now))
      : await loadFeedbackSummary(env,easternDay(now),now)
  } catch {
    return reply('REPORT_UNAVAILABLE',503)
  }
  try {
    const accepted=await sendEmail(env,'manual-'+kind+'-'+now.getTime(),message)
    return accepted?reply('ACCEPTED',200):reply('SEND_FAILED',502)
  } catch {
    return reply('UNCONFIRMED',503)
  }
}
