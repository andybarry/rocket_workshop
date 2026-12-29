import { rollup } from './archive.js'
import { enqueue, storageMessage } from './mail.js'

async function size(db) {
  const result=await db.prepare('SELECT 1').run()
  return result.meta?.size_after
}
async function sample(db,measure) {
  try {
    const bytes=await measure(db)
    if (Number.isSafeInteger(bytes) && bytes>0) return bytes
  } catch { /* No inference from row counts or deleted pages. */ }
  return null
}

export async function checkStorage(db,now,today,enabled,measure=size) {
  const {results:[stored]}=await db.prepare('SELECT revision,state FROM website_management WHERE id=1').all()
  let revision=stored.revision
  const state=JSON.parse(stored.state)
  if(state.checked && state.checked>now.toISOString())return
  state.checked=now.toISOString()
  state.enabled=enabled
  const queue=[]
  const notice=level=>queue.push(enqueue(db,'storage-'+level+'-'+revision,now,storageMessage(level,state)))
  // Both retries and overlapping schedules must win a revision check before
  // changing anything. A month and its "measurement pending" marker commit together.
  async function save(queries=[]) {
    await db.batch([
      db.prepare('INSERT OR REPLACE INTO website_guard SELECT 1,revision=? FROM website_management WHERE id=1').bind(revision),
      ...queries,...queue,
      db.prepare('UPDATE website_management SET revision=revision+1,state=? WHERE id=1').bind(JSON.stringify(state))
    ])
    revision++
    queue.length=0
  }
  function finish(reason=null) {
    state.active=false
    state.paused=reason
    state.pending=null
    notice(90)
    return save()
  }
  function warnings() {
    for(const level of [80,95]){
      if (state.bytes>=level*5e6 && !state['above'+level]) notice(level)
      state['above'+level]=state.bytes>=level*5e6
    }
  }
  function reconcile() {
    if (state.bytes==null) return finish('Database size could not be verified. Check storage before resuming.')
    warnings()
    if(state.pending && state.bytes>=state.pending) return finish('Reported size did not decrease. Review reusable database space before resuming.')
    state.pending=null
    if(state.bytes<=400e6) return finish()
  }
  state.bytes=await sample(db,measure)
  if(!enabled) return save()
  if(state.active) {
    const stopped=reconcile()
    if(stopped)return stopped
  } else {
    if(state.bytes==null)return save()
    warnings()
    if(state.paused || state.bytes<450e6)return save()
    state.active=true
    state.months=[]
    state.before=state.bytes
  }

  // One completed month per hourly invocation keeps query usage bounded.
  const current=today.slice(0,7)+'-01'
  const oldest=await db.prepare('SELECT day FROM website_days WHERE day < ? ORDER BY day LIMIT 1').bind(current).all()
  if(!oldest.results.length)return finish('No completed month remains. The current month was preserved.')
  const month=oldest.results[0].day.slice(0,7)
  // On the first of a month the nightly compaction may still be due.
  // Do not remove a day until its temporary counters have been folded.
  const open=await db.prepare('SELECT day FROM website_bins WHERE day>=? AND day<? LIMIT 1')
    .bind(month+'-01',month+'-32').all()
  if(open.results.length) return save()
  state.months.push(month)
  state.pending=state.bytes
  try {
    await save(rollup(db,month+'-01',month+'-32'))
  } catch {
    // A failed transaction left the original month intact. The same revision
    // check prevents a stale invocation from overriding a successful commit.
    state.months.pop()
    return finish('The archive transaction could not be verified. Review the database before resuming.')
  }
  state.bytes=await sample(db,measure)
  return reconcile() || save()
}
