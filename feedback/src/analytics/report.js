export const dayMs = 86400000
export const iso = value => new Date(value).toISOString().slice(0, 10)
export const shift = (value, days) => iso(Date.parse(value) + days * dayMs)
export const dateLabel = (date, year = false) => new Date(date).toLocaleDateString('en-US', {
  timeZone: 'UTC', month: 'short', day: 'numeric', ...(year ? { year: 'numeric' } : {})
})
export const fmt = n => n == null ? '—' : n.toLocaleString('en-US')
export const pct = (value, total) => total ? (100 * value / total).toFixed(1).replace(/\.0$/, '') + '%' : '—'
export const count = (data = {}) => Object.values(data).reduce((a,b) => a+b, 0)
export const sorted = data => Object.entries(data || {}).sort((a,b) => b[1]-a[1])
export const metrics = { views:'Page views', clicks:'Clicks', engaged:'Views of 30s+', inquiries:'Inquiries' }
export const trendGroups = ['pages','workshopViews','locationViews','devices']
export const labels = {
  pages:'Page views', navigation:'Navigation clicks', paths:'Page to page clicks', placement:'Click location',
  workshops:'Workshop selections', workshopViews:'Workshop page views', workshopPlans:'Planning opens by workshop',
  workshopInquiries:'Inquiries by workshop page', locations:'Destination selections', locationViews:'Location page views',
  locationInterest:'Workshop clicks from locations', participants:'Participant selections', programs:'Program selections',
  countries:'Countries', states:'US states', cities:'Approximate cities', regions:'Regions',
  devices:'Devices', browsers:'Browsers', systems:'Operating systems', screens:'Screen sizes', languages:'Displayed language',
  sources:'Traffic sources', terms:'Google search clicks', time:'Time in view', depth:'Page depth', sections:'Sections reached',
  interactions:'Content interactions', languageChanges:'Language changes', plan:'Plan a Workshop', contact:'Contact Us',
  leads:'Inquiries by page', scheduling:'Scheduling and email', failures:'Form failures',
  speed:'Load time', slow:'Slow page loads', response:'Response to interaction', stability:'Layout shifts', errors:'Technical errors',
  mobileLoad:'Mobile loading', desktopLoad:'Desktop loading', hours:'Hour of day (UTC)', weekdays:'Day of week'
}

export function rangeFor(value, today = iso(Date.now())) {
  let to = today, from = today
  if (value === 'yesterday') from = to = shift(today, -1)
  else if (value === 'week') from = shift(today, -((new Date(today).getUTCDay()+6)%7))
  else if (value === 'year') from = today.slice(0,4)+'-01-01'
  else from = shift(today, 1 - Number(value))
  return {from,to}
}
export function previousRange({from,to}) {
  return {from:shift(from,-(1+(Date.parse(to)-Date.parse(from))/dayMs)), to:shift(from,-1)}
}
export function totals(rows) {
  return Object.fromEntries(Object.keys(metrics).map(key => [key,
    rows.reduce((total,row) => total + (row.missing ? 0 : row[key] || 0), 0)]))
}

// A missing day is a gap. Never silently turn an unavailable report into zeros.
export function validateReport(data, range) {
  if (!data || data.from !== range.from || data.to !== range.to ||
      !Array.isArray(data.series) || !Array.isArray(data.previous) || !data.groups ||
      !Number.isFinite(Date.parse(data.updated)) || data.sample) return false
  const days = 1 + (Date.parse(range.to)-Date.parse(range.from))/dayMs
  const isCount = v => Number.isSafeInteger(v) && v >= 0
  const record = v => v && typeof v === 'object' && !Array.isArray(v)
  const groups = obj => record(obj) && Object.values(obj).every(group =>
    record(group) && Object.values(group).every(isCount))
  const period = (rows,start) => rows.length === days && rows.every((row,i) =>
    row && row.date === shift(start,i) && (row.missing === true ||
    (Object.keys(metrics).every(k => isCount(row[k])) && (!row.groups || groups(row.groups)))))
  const numeric = obj => !obj || (record(obj) && Object.entries(obj).every(([k,v]) =>
    k === 'updated' ? Number.isFinite(Date.parse(v)) : Number.isFinite(v) && v >= 0))
  if(data.archive&&(!Array.isArray(data.archive.months)||
    !data.archive.months.every(row=>record(row)&&/^\d{4}-\d{2}$/.test(row.month)&&
      ['days','incomplete',...Object.keys(metrics)].every(key=>isCount(row[key])))))return false
  return period(data.series,range.from) &&
    (!data.previous.length || period(data.previous,previousRange(range).from)) && groups(data.groups) &&
    (!data.recent || [5,15,30].every(k=>isCount(data.recent[k]))) &&
    numeric(data.usage) && numeric(data.search)
}

export function csvText(data) {
  const rows = [
    ['Website Analytics',data.sample ? 'SAMPLE DATA' : 'Stage One Education',data.from,data.to],
    ['Updated (UTC)',data.updated, data.partial ? 'Incomplete' : ''],
    ['Period','Date',...Object.values(metrics)],
  ]
  for (const [name, days] of [['Selected',data.series],['Previous',data.previous]]) {
    for (const day of days) rows.push([name,day.date,...(day.missing ? ['Unavailable'] : Object.keys(metrics).map(k=>day[k]))])
  }
  rows.push([], ['Report','Category','Count'])
  for (const [key,group] of Object.entries(data.groups)) {
    for (const [label,n] of Object.entries(group)) rows.push([labels[key] || key,label,n])
  }
  rows.push([], ['Period','Date','Report','Category','Count'])
  for (const [period,days] of [['Selected',data.series],['Previous',data.previous]]) {
    for (const day of days) for (const name of trendGroups) {
      for (const [key,value] of Object.entries(day.groups?.[name] || {})) {
        rows.push([period,day.date,labels[name],key,value])
      }
    }
  }
  for (const [key,group] of Object.entries({Recent:data.recent,Usage:data.usage,Search:data.search})) {
    for (const [label,value] of Object.entries(group || {})) rows.push([key,label,value])
  }
  if (data.archive?.months.length) {
    rows.push([],['Archived month (UTC)','Days recorded','Incomplete days',...Object.values(metrics)])
    for (const row of data.archive.months) rows.push([row.month,row.days,row.incomplete,...Object.keys(metrics).map(k=>row[k])])
  }
  const cell = value => {
    const raw = String(value ?? '')
    const text = /^\s*[=+@-]/.test(raw) ? "'" + raw : raw
    return '"' + text.replaceAll('"','""') + '"'
  }
  return '\uFEFF' + rows.map(row => row.map(cell).join(',')).join('\r\n')
}
export function downloadReport(data) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([csvText(data)], {type:'text/csv;charset=utf-8'}))
  link.download = (data.sample ? 'sample-' : '')+'stage-one-'+data.from+'-to-'+data.to+'.csv'
  link.click()
  setTimeout(()=> URL.revokeObjectURL(link.href),1000)
}
