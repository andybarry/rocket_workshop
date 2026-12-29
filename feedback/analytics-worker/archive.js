// Keep five calendar years of daily totals, then retain only monthly counts.
// Use the last valid day in the target month when today is February 29.
export function retentionCutoff(now) {
  const year=now.getUTCFullYear()-5
  const month=now.getUTCMonth()
  const end=new Date(Date.UTC(year,month+1,0)).getUTCDate()
  return new Date(Date.UTC(year,month,Math.min(now.getUTCDate(),end))).toISOString().slice(0,10)
}

export async function archiveDays(db, now) {
  const cutoff=retentionCutoff(now)
  // D1 batches commit atomically. A failed summary, removal, or status write
  // rolls back all three. A retry only sees days that still need archiving.
  await db.batch([
    db.prepare(`INSERT INTO website_months (month,days,incomplete,views,clicks,engaged,inquiries)
      SELECT substr(day,1,7),count(*),sum(incomplete),sum(views),sum(clicks),sum(engaged),sum(inquiries)
        FROM website_days WHERE day < ? GROUP BY substr(day,1,7)
      ON CONFLICT(month) DO UPDATE SET
        days=days+excluded.days, incomplete=incomplete+excluded.incomplete,
        views=views+excluded.views, clicks=clicks+excluded.clicks,
        engaged=engaged+excluded.engaged, inquiries=inquiries+excluded.inquiries`).bind(cutoff),
    db.prepare('DELETE FROM website_days WHERE day < ?').bind(cutoff),
    db.prepare(`INSERT INTO website_archive_status(id,checked,cutoff) VALUES (1,?,?)
      ON CONFLICT(id) DO UPDATE SET checked=excluded.checked, cutoff=excluded.cutoff
      WHERE excluded.checked>checked`).bind(now.toISOString(),cutoff)
  ])
}
