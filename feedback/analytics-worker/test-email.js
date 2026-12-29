import { easternDay, shift } from '../src/analytics/report.js'
import { feedbackSummary, weeklyReport } from './mail.js'
import { senderReady, sendEmail } from './gmail.js'

// Use the same templates as scheduled mail, with synthetic data only.
function sampleWeek(now,today) {
  const from=shift(today,-7-(new Date(today).getUTCDay()+6)%7)
  const series=[13,18,22,17,20,12,8].map((visitors,i)=>{
    const home=visitors+3
    return {
      date:shift(from,i),visitors,views:home+12,inquiries:i%2,
      groups:{pages:{Home:home,'AI Workshop':8,'Robotics Workshop':4}},
      frequency:{Home:[visitors-3,3,0,0],'AI Workshop':[4,2,0,0],'Robotics Workshop':[2,1,0,0]}
    }
  })
  const updated=now.toISOString()
  return weeklyReport({
    from,to:shift(from,6),series,previous:[],updated,estimatesEnabled:true,
    storage:{checked:updated,bytes:86e6,enabled:true},
    archive:{checked:updated,months:[]},mail:{pending:0,failed:0},
    usage:{updated,requests:4625,reads:148900,writes:13210}
  })
}

function sampleMessage(kind,now) {
  const today=easternDay(now)
  const message=kind==='analytics'?sampleWeek(now,today):
    feedbackSummary(shift(today,-1),{AI:12,Robotics:8,Mechanical:4,Instructor:1})
  const notice='[TEST] Sample data only. This is a delivery test.'
  return {
    subject:'[TEST] '+message.subject,
    text:notice+'\n\n'+message.text,
    html:'<div style="background:#fff2da;padding:12px;text-align:center;color:#823b0d;font:bold 14px Arial,sans-serif">'+notice+'</div>'+message.html
  }
}

export async function testEmail(request,env,kind,now=new Date()) {
  const reply=(code,status)=>Response.json({code},{status,headers:{'Cache-Control':'private, no-store'}})
  const token=env.TEST_EMAIL_TOKEN
  if(!/^[a-f0-9]{64}$/.test(token||'') || token===env.REPORT_TOKEN || token===env.FEEDBACK_SUMMARY_TOKEN ||
      request.headers.get('Authorization')!=='Bearer '+token) return reply('UNAUTHORIZED',401)
  // A zero-length POST may have a readable but empty stream in Workers.
  if(!['feedback','analytics'].includes(kind) || (request.body && !(await request.body.getReader().read()).done)) {
    return reply('INVALID_REQUEST',400)
  }
  if(!senderReady(env))return reply('NOT_CONFIGURED',503)

  // The atomic claim also protects against duplicate clicks from different
  // browser tabs or servers. No manual message will be retried by the cron.
  try {
    const result=await env.DB.prepare(`INSERT INTO website_test_mail(kind,attempted) VALUES (?,?)
      ON CONFLICT(kind) DO UPDATE SET attempted=excluded.attempted
      WHERE attempted<=excluded.attempted-60000`).bind(kind,now.getTime()).run()
    if((result.meta?.changes??result.changes)!==1)return reply('COOLDOWN',429)
    const accepted=await sendEmail(env,'test-'+kind+'-'+now.getTime(),sampleMessage(kind,now))
    return accepted?reply('ACCEPTED',200):reply('SEND_FAILED',502)
  } catch {
    return reply('UNCONFIRMED',503)
  }
}
