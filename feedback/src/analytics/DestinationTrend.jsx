import { memo, useMemo, useState } from 'react'
import { Card, Empty, TimeAxis } from './Charts'
import { dateLabel, fmt } from './report'
import { destinationLines } from './destinations'

const position = (i, length) => length===1 ? 50 : i*100/(length-1)

// Keep paths independent of the pointer so moving over a multi-year range
// does not redraw every day for every city.
const Trace = memo(function Trace({values, color, top, previous=false, dim=false}) {
  let path=''
  const points=[]
  values.forEach((value,i)=>{
    if(value==null) return
    const x=position(i,values.length), y=(1-value/top)*100
    path+=(values[i-1]==null?'M':'L')+x+' '+y+' '
    if(values.length<=7 || (values[i-1]==null && values[i+1]==null)) {
      points.push(<i key={i} className="wa-point" style={{left:x+'%',top:y+'%',background:color}}/>)
    }
  })
  return <div className="wa-trace" aria-hidden="true" style={{opacity:dim ? 0.12 : 1}}>
    <svg viewBox="0 0 100 100" preserveAspectRatio="none">
      <path d={path} fill="none" stroke={color} strokeWidth={previous?1.8:2.2} strokeLinejoin="round"
        strokeDasharray={previous?'5 4':undefined} vectorEffect="non-scaling-stroke"/>
    </svg>
    {points}
  </div>
})

export default function DestinationTrend({data}) {
  const lines=useMemo(()=>destinationLines(data),[data])
  const [selection,choose]=useState('all')
  const [highlight,setHighlight]=useState(null)
  const [cursor,setCursor]=useState(null)
  const [compare,setCompare]=useState(true)
  const [table,setTable]=useState(false)
  const {series,previous}=data
  const length=series.length
  const selected=lines.find(line=>line.name===selection)
  const visible=selected?[selected]:selection==='top'?lines.slice(0,5):lines
  const canCompare=selected && previous.length===length && selected.previous.some(n=>n!=null)
  const both=canCompare&&compare
  const peak=Math.max(4,...visible.map(line=>Math.max(...line.values)),both?Math.max(...selected.previous):0)
  const unit=10**Math.floor(Math.log10(peak/4))
  const top=Math.ceil(peak/(4*unit))*4*unit
  const pos=cursor==null?null:Math.min(length-1,cursor)
  const x=i=>position(i,length)+'%'
  const label=i=>dateLabel(series[i].date,true)
  const read=i=>label(i)+'. '+visible.map(line=>line.name+' '+fmt(line.values[i])).join(', ')
  function move(event) {
    const box=event.currentTarget.getBoundingClientRect()
    setCursor(Math.max(0,Math.min(length-1,Math.round((event.clientX-box.left)/box.width*(length-1)))))
  }
  function select(name) {
    choose(name)
    setCursor(null)
    setHighlight(null)
  }
  const available=visible.some(line=>line.values.some(n=>n!=null))
  return <Card title="Destination page views over time" className="wa-destinations"
    sub="Daily views of each destination page. Select a name to focus on one destination."
    action={<div className="wa-destination-controls">
      {canCompare&&<label className="wa-compare"><input type="checkbox" checked={compare} onChange={e=>setCompare(e.target.checked)}/>Compare previous period</label>}
      <select className="wa-select" aria-label="Destinations to plot" value={selection} onChange={e=>select(e.target.value)}>
        <option value="all">All destinations</option><option value="top">Top 5 destinations</option>
        {lines.map(({name})=><option key={name}>{name}</option>)}
      </select>
    </div>}>
    <div className="wa-destination-layout">
      <div className="wa-destination-chart">
        {!available?<Empty>Daily destination counts are unavailable for these dates.</Empty>:<>
          <div className="wa-destination-caption">
            <span>{pos==null?'Page views per day':label(pos)}</span>
            {both&&<span>{pos==null?'Previous period':dateLabel(previous[pos].date,true)+' · '+fmt(selected.previous[pos])}</span>}
          </div>
          <div className="wa-plot" role="slider" tabIndex={0} aria-label="Destination page views by date"
            aria-valuemin={1} aria-valuemax={length} aria-valuenow={(pos??0)+1} aria-valuetext={read(pos??0)}
            onPointerMove={move} onClick={move} onPointerLeave={()=>setCursor(null)}
            onFocus={()=>setCursor(0)} onBlur={()=>setCursor(null)}
            onKeyDown={event=>{
              if(event.key==='Escape')setCursor(null)
              if(event.key==='ArrowLeft'||event.key==='ArrowRight') {
                event.preventDefault()
                setCursor(Math.max(0,Math.min(length-1,(pos??0)+(event.key==='ArrowLeft'?-1:1))))
              }
            }}>
            {[0,1,2,3,4].map(i=><div key={i} className="wa-gridline" style={{top:i*25+'%'}}><span>{fmt(top*(4-i)/4)}</span></div>)}
            {both&&<Trace values={selected.previous} color="#95a5ba" top={top} previous/>}
            {visible.map(line=><Trace key={line.name} values={line.values} color={line.color} top={top}
              dim={!!highlight && highlight!==line.name}/>)}
            <TimeAxis rows={series}/>
            {pos!=null&&<div className="wa-cursor" style={{left:x(pos)}}>
              {visible.map(line=>line.values[pos]!=null&&<i key={line.name} className="wa-point"
                style={{top:(1-line.values[pos]/top)*100+'%',background:line.color}}/>)}
            </div>}
          </div>
        </>}
      </div>
      <div className="wa-destination-key">
        <div><b>Destination</b><b>{pos==null?'Total views':label(pos)}</b></div>
        {lines.map(line=><button key={line.name} type="button" aria-pressed={selected===line}
          onMouseEnter={()=>visible.includes(line)&&setHighlight(line.name)} onMouseLeave={()=>setHighlight(null)}
          onClick={()=>select(selected===line?'all':line.name)}>
          <i aria-hidden="true" style={{background:visible.includes(line)?line.color:'#c7d0dd'}}/>
          <span>{line.name}</span><b>{fmt(pos==null?line.total:line.values[pos])}</b>
        </button>)}
      </div>
    </div>
    {available&&<details className="wa-table" onToggle={e=>setTable(e.currentTarget.open)}>
      <summary>View data table</summary>
      {table&&<table>
        <thead><tr><th>Date</th>{visible.map(line=><th key={line.name}>{line.name}</th>)}{both&&<th>Previous</th>}</tr></thead>
        <tbody>{series.map((row,i)=><tr key={row.date}><td>{label(i)}</td>
          {visible.map(line=><td key={line.name}>{fmt(line.values[i])}</td>)}
          {both&&<td>{fmt(selected.previous[i])}</td>}
        </tr>)}</tbody>
      </table>}
    </details>}
  </Card>
}
