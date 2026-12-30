// Keep each destination's color consistent when its rank or the date range changes.
const colors = {
  'Boston': '#2466cf', 'Orlando': '#e85226', 'New Haven': '#008577',
  'San Francisco': '#8752bf', 'Washington, DC': '#cc357f', 'Los Angeles': '#b67100',
  'Berkeley': '#0086ae', 'Houston': '#547e14', 'Atlanta': '#aa3743',
  'Ann Arbor': '#4851a5', 'Denver': '#995d3e', 'Other US Cities': '#65758b'
}

function dailyView(row, name) {
  if (row.missing) return null
  const group = row.groups?.locationViews ?? row.groups?.pages
  // A measured day with only non-destination views is a real zero.
  if (!group) return row.views === 0 ? 0 : null
  return group[name] ?? 0
}

export function destinationLines({ series, previous, groups }) {
  const names = new Set([...Object.keys(colors), ...Object.keys(groups.locationViews || {})])
  return Array.from(names, (name, index) => {
    const values = series.map(row => dailyView(row, name))
    const recorded = values.filter(value => value != null)
    return {
      name, color: colors[name] || 'hsl(' + (index * 137 % 360) + ' 69% 40%)',
      total: groups.locationViews?.[name] ?? (recorded.length ? recorded.reduce((n,v)=>n+v,0) : null),
      values, previous: previous.map(row => dailyView(row, name))
    }
  }).sort((a,b) => (b.total ?? -1) - (a.total ?? -1) || a.name.localeCompare(b.name))
}
