// Keep five calendar years of daily totals, then retain only monthly counts.
// Use the last valid day in the target month when today is February 29.
export function retentionCutoff(now) {
  const year=now.getUTCFullYear()-5
  const month=now.getUTCMonth()
  const end=new Date(Date.UTC(year,month+1,0)).getUTCDate()
  return new Date(Date.UTC(year,month,Math.min(now.getUTCDate(),end))).toISOString().slice(0,10)
}

// Build expected cumulative counts from the exact rows being moved. All writes,
// verification, deletion and the scheduler checkpoint share one transaction.
export function rollup(db,from,until) {
  const source="day >= ? AND day < ?"
  const site="json_extract(breakdowns,'$.audience.site')"
  const eligible=`incomplete=0 AND json_extract(${site},'$[0]')=views`
  return [
    db.prepare(`INSERT INTO website_rollup
      WITH incoming AS (
        SELECT substr(day,1,7) month,count(*) days,sum(incomplete) incomplete,
          sum(views) views,sum(clicks) clicks,sum(engaged) engaged,sum(inquiries) inquiries,
          sum(CASE WHEN ${eligible} THEN 1 ELSE 0 END) measured_days,
          sum(CASE WHEN ${eligible} THEN
            json_extract(${site},'$[1]') + json_extract(${site},'$[2]') +
            json_extract(${site},'$[3]') + json_extract(${site},'$[4]') ELSE 0 END) visitors
        FROM website_days WHERE ${source} GROUP BY substr(day,1,7))
      SELECT i.month,i.days+coalesce(m.days,0),i.incomplete+coalesce(m.incomplete,0),
        i.views+coalesce(m.views,0),i.clicks+coalesce(m.clicks,0),
        i.engaged+coalesce(m.engaged,0),i.inquiries+coalesce(m.inquiries,0),
        i.measured_days+coalesce(v.measured_days,0),i.visitors+coalesce(v.visitors,0)
        FROM incoming i LEFT JOIN website_months m USING(month)
        LEFT JOIN website_month_visitors v USING(month)`).bind(from,until),
    db.prepare(`INSERT OR REPLACE INTO website_months
      SELECT month,days,incomplete,views,clicks,engaged,inquiries FROM website_rollup`),
    db.prepare(`INSERT OR REPLACE INTO website_month_visitors
      SELECT month,measured_days,visitors FROM website_rollup WHERE measured_days>0`),
    db.prepare(`INSERT OR REPLACE INTO website_guard SELECT 1, NOT EXISTS(
      SELECT * FROM website_rollup EXCEPT
      SELECT month,days,incomplete,views,clicks,engaged,inquiries,
        coalesce(measured_days,0),coalesce(visitors,0)
      FROM website_months LEFT JOIN website_month_visitors USING(month)
      WHERE month IN (SELECT month FROM website_rollup))`),
    db.prepare(`DELETE FROM website_days WHERE ${source}`).bind(from,until),
    db.prepare('DELETE FROM website_rollup')
  ]
}

export async function archiveDays(db, now, calendarDay=now) {
  const cutoff=retentionCutoff(calendarDay)
  await db.batch([
    ...rollup(db,'',cutoff),
    db.prepare(`INSERT INTO website_archive_status(id,checked,cutoff) VALUES (1,?,?)
      ON CONFLICT(id) DO UPDATE SET checked=excluded.checked, cutoff=excluded.cutoff
      WHERE excluded.checked>checked`).bind(now.toISOString(),cutoff)
  ])
}
