import { useEffect, useId, useRef, useState } from 'react'
import { ArrowDownRight, ArrowUpRight, ChevronRight, Users, Eye, MousePointerClick, Timer, Mail, X } from 'lucide-react'
import { count, dateLabel, fmt, labels, chartMetrics as metrics, dailyAudience, pct, sorted, totals } from './report'

const colors=['#ed5737','#2a70c9','#08857e','#825ac1','#b04077']
const icons=[Users,Eye,MousePointerClick,Timer,Mail]
const indexOf = key => Object.keys(metrics).indexOf(key)
function segments(rows,key,max,w,h){
  let d='', active=false
  rows.forEach((r,i)=>{
    if (r.missing || r[key]==null) { active=false; return }
    const x=rows.length===1?w/2:i*w/(rows.length-1)
    d+=(active?' L':' M')+x+' '+(h-(r[key]/max*h))
    active=true
  })
  return d
}

const summary=rows=>({...totals(rows),visitors:dailyAudience(rows).visitors})
export function Stats({data}){
  const [metric,setMetric]=useState(null)
  const dialog=useRef(null)
  useEffect(()=>{
    if(metric) dialog.current.showModal()
  },[metric])
  const a=summary(data.series), b=summary(data.previous)
  const complete=!data.partial && data.previous.length===data.series.length && !data.previous.some(r=>r.missing||r.incomplete)
  return <><div className="wa-stats">
    {Object.entries(metrics).map(([key,label],i)=>{
      const comparable=complete && (key!=='visitors' || [...data.series,...data.previous].every(r=>r.visitors!=null))
      const Icon=icons[i], up=a[key]>=b[key], Arrow=up?ArrowUpRight:ArrowDownRight
      const range=data.series.slice(-60)
      return <button key={key} className="wa-stat" aria-haspopup="dialog" style={{'--tone':colors[i]}}
        onClick={()=>setMetric(key)}>
        <span className="wa-stat-name"><Icon size={16}/>{label}</span>
        <strong>{fmt(a[key])}</strong>
        {comparable && a[key]===b[key] ? <small>No change</small> :
          comparable && b[key]>0 ? <span className={'wa-change '+(up?'':'wa-fall')}>
          <Arrow size={14}/>{up?'+':'−'}{pct(Math.abs(a[key]-b[key]),b[key])}</span> : <small>No comparison</small>}
        {range.length>1 && <svg className="wa-spark" viewBox="0 -2 100 36" preserveAspectRatio="none" aria-hidden="true">
          <path d={segments(range,key,Math.max(1,...range.map(d=>d[key]||0)),100,32)} fill="none" stroke={colors[i]} strokeWidth="1.8" strokeLinejoin="round" vectorEffect="non-scaling-stroke"/>
        </svg>}
      </button>
    })}
  </div>
  <dialog className="wa-expanded" ref={dialog} aria-label={metrics[metric]} onClose={()=>setMetric(null)}>
    <div className="wa-expanded-head">
      <span>{dateLabel(data.from,true)}{data.from!==data.to&&' – '+dateLabel(data.to,true)}</span>
      <button type="button" onClick={()=>dialog.current.close()} aria-label="Close chart"><X size={19}/></button>
    </div>
    {metric&&<Trend data={data} metric={metric}/>}
  </dialog></>
}

export function Card({title,sub,action,children,className=''}){
  return <section className={'wa-card '+className}>
    <div className="wa-card-head"><div><h2>{title}</h2>{sub&&<p>{sub}</p>}</div>{action}</div>{children}
  </section>
}
export function More({onClick}) {
  return <button className="wa-more" onClick={onClick}>View all <ChevronRight size={14}/></button>
}

function tableDate(row) {
  return row.end ? dateLabel(row.date)+' – '+dateLabel(row.end,true) : dateLabel(row.date,true)
}

export function TimeAxis({rows}){
  const axis=useRef(null)
  const [width,setWidth]=useState(0)
  useEffect(()=>{
    const el=axis.current
    setWidth(el.clientWidth)
    if(!window.ResizeObserver)return
    const observer=new ResizeObserver(([entry])=>setWidth(entry.contentRect.width))
    observer.observe(el)
    return ()=>observer.disconnect()
  },[])
  const last=rows.length-1
  const year=rows.length>180 || !!rows[0].end
  const capacity=Math.max(1,Math.min(15,Math.floor(width/(year?100:72))))
  // Spread whole-day ticks evenly and keep both ends of the range visible.
  const stride=Math.max(1,Math.ceil(last/capacity))
  const intervals=Math.floor(last/stride)
  return <div ref={axis} className="wa-time-axis" aria-hidden="true">
    {Array.from({length:intervals+1},(_,index)=>{
      const i=intervals?Math.round(index*last/intervals):0
      const date=i===last && rows[i].end ? rows[i].end : rows[i].date
      return <span key={i} className="wa-tick" style={{left:(last?i*100/last:50)+'%'}}>{dateLabel(date,year)}</span>
    })}
  </div>
}

function buckets(rows,step,metric){
  const days=rows.map(r=>r[metric]==null?{...r,missing:true}:r)
  if(step===1)return days
  const result=[]
  for(let i=0;i<days.length;i+=step){
    const slice=days.slice(i,i+step)
    result.push({date:slice[0].date,end:slice.at(-1).date,missing:slice.some(day=>day.missing),...summary(slice)})
  }
  return result
}
export function DetailTrend({data,group,filterLabel}){
  const [selected,setSelected]=useState('')
  const items=sorted(data.groups[group]).map(([k])=>k)
  const key=items.includes(selected)?selected:items[0]
  const series=rows=>rows.map(row=>({
    date:row.date, missing:row.missing||!row.groups?.[group], views:row.groups?.[group]?.[key]??0
  }))
  if(!key || !data.series.some(row=>row.groups?.[group])) return null
  return <Trend data={{series:series(data.series),previous:series(data.previous)}} metric="views" compact
    filter={<select aria-label={filterLabel} value={key} onChange={e=>setSelected(e.target.value)} className="wa-select">
      {items.map(label=><option key={label}>{label}</option>)}
    </select>}/>
}

export function Trend({data, metric, filter, compact=false}){
  const id=useId(), ref=useRef(null)
  const [showTable,setShowTable]=useState(false)
  const [cursor,setCursor]=useState(null)
  const [compare,setCompare]=useState(true)
  const tone=colors[indexOf(metric)]
  const step=Math.max(1,Math.ceil(data.series.length/366))
  const now=buckets(data.series,step,metric), old=buckets(data.previous,step,metric)
  const canCompare=old.length===now.length && old.some(r=>!r.missing)
  const both=compare&&canCompare
  const max=Math.max(...[...now,...(both?old:[])].map(d=>d[metric]||0),4)
  const unit=10**Math.floor(Math.log10(max/4))
  const top=Math.ceil(max/4/unit)*unit*4
  const x=i=>now.length===1?50:i*100/(now.length-1)
  const y=v=>(1-v/top)*100
  const pos=cursor==null?null:Math.min(cursor,now.length-1)
  const line=segments(now,metric,top,800,210)
  function move(evt){
    const box=ref.current.getBoundingClientRect()
    setCursor(Math.max(0,Math.min(now.length-1,Math.round((evt.clientX-box.left)/box.width*(now.length-1)))))
  }
  const measured=now.filter(r=>!r.missing).length
  const interval=step===1?'Daily totals':'Totals in '+step+'-day intervals'
  const coverage=measured<now.length ? measured+' of '+now.length+(step===1?' days':' intervals') : interval
  if (!measured) return <Card title={metrics[metric]} className={compact?'wa-compact':''}>
    <Empty>{metric==='visitors'?'No visitor estimates for this period.':'No measurements for this period.'}</Empty>
  </Card>
  return <Card title={metrics[metric]+(compact&&!filter?'':' over time')} className={compact?'wa-trend wa-compact':'wa-trend'}
    sub={compact?null:interval}
    action={<div className="wa-chart-tools">
      {filter}
      <div className="wa-legend"><span style={{'--tone':tone}}>{compact?coverage:'Selected period'}</span>{both&&<span>Previous period</span>}</div>
      {canCompare&&<label className="wa-compare"><input type="checkbox" checked={compare} onChange={e=>setCompare(e.target.checked)}/> Compare</label>}
    </div>}>
    <div ref={ref} className="wa-plot" onPointerMove={move} onPointerLeave={()=>setCursor(null)} onClick={move}
      role="slider" tabIndex="0" aria-label={metrics[metric]+' by date'} aria-valuemin={1} aria-valuemax={now.length}
      aria-valuenow={(pos??0)+1} aria-valuetext={tableDate(now[pos??0])+' '+(now[pos??0].missing?'No data':fmt(now[pos??0][metric]))}
      onFocus={()=>setCursor(0)} onBlur={()=>setCursor(null)}
      onKeyDown={e=>{
        if (e.key==='ArrowLeft'||e.key==='ArrowRight') {
          e.preventDefault()
          setCursor(Math.max(0,Math.min(now.length-1,(pos??0)+(e.key==='ArrowLeft'?-1:1))))
        } else if (e.key==='Escape') setCursor(null)
      }}>
      {[0,1,2,3,4].map(i=><div key={i} className="wa-gridline" style={{top:(i*25)+'%'}}><span>{fmt(top*(4-i)/4)}</span></div>)}
      <svg aria-hidden="true" viewBox="0 0 800 210" preserveAspectRatio="none">
        <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={tone} stopOpacity=".19"/><stop offset="100%" stopColor={tone} stopOpacity=".015"/>
        </linearGradient></defs>
        {now.length>1 && !now.some(r=>r.missing)&&<path d={line+' L800 210 L0 210 Z'} fill={'url(#'+id+')'}/>}
        {both && <path d={segments(old,metric,top,800,210)} fill="none" stroke="#95a5ba" strokeWidth="1.9" strokeDasharray="5 5" vectorEffect="non-scaling-stroke"/>}
        <path d={line} fill="none" stroke={tone} strokeWidth="2.6" strokeLinejoin="round" vectorEffect="non-scaling-stroke"/>
      </svg>
      {now.map((r,i)=>!r.missing&&(now.length<=14||i===pos||i===now.length-1||now[i-1]?.missing||now[i+1]?.missing)&&
        <i key={i} className="wa-point" style={{left:x(i)+'%',top:y(r[metric])+'%',background:tone}}/>)}
      {both && now.length===1&&!old[0].missing&&<i className="wa-point" style={{left:'50%',top:y(old[0][metric])+'%',background:'#95a5ba'}}/>}
      <TimeAxis rows={now}/>
      {pos!=null&&<div className="wa-cursor" style={{left:x(pos)+'%'}}>
        <div style={{transform:'translateX(-'+x(pos)+'%)'}} role="tooltip">
          <div>{tableDate(now[pos])}<b>{now[pos].missing?'—':fmt(now[pos][metric])}</b></div>
          {both&&<div>{tableDate(old[pos])}<b>{old[pos].missing?'—':fmt(old[pos][metric])}</b></div>}
        </div>
      </div>}
    </div>
    <details className="wa-table" onToggle={e=>setShowTable(e.currentTarget.open)}><summary>View data table</summary>
      {showTable&&<table><thead><tr><th>Date</th><th>{metrics[metric]}</th>{both&&<th>Previous</th>}</tr></thead>
      <tbody>{now.map((r,i)=><tr key={r.date}><td>{tableDate(r)}</td><td>{r.missing?'—':fmt(r[metric])}</td>{both&&<td>{old[i].missing?'—':fmt(old[i][metric])}</td>}</tr>)}</tbody></table>}
    </details>
  </Card>
}

export function Empty({children}) {
  return <p className="wa-empty">{children||'No measurements for this period.'}</p>
}

export function Bars({values,limit,ordered=false,color=colors[0],base}){
  const items=(ordered?Object.entries(values||{}):sorted(values)).slice(0,limit)
  const high=Math.max(1,base||0,...items.map(([,v])=>v))
  if(!items.length)return <Empty/>
  return <div className="wa-bars">{items.map(([name,n])=>
    <div key={name} className="wa-bar" title={name+' · '+fmt(n)}>
      <span>{name}</span><b>{fmt(n)}{base>0&&<small> {pct(n,base)}</small>}</b>
      <div><i style={{width:(n/high)*100+'%',background:color}}/></div>
    </div>)}</div>
}
export function Ranking({groups,name,title,sub,link,...props}){
  return <Card title={title||labels[name]} sub={sub} action={link&&<More onClick={link}/>}>
    <Bars values={groups[name]} {...props}/>
  </Card>
}

export function Donut({values,title,link,center='views'}){
  const total=count(values)
  const items=sorted(values)
  const palette=['#2a70c9','#17a18d','#f16a46','#8564c4','#dbac49','#7790a6']
  const parts=items.length>6?[...items.slice(0,5),['Remaining',items.slice(5).reduce((s,[,v])=>s+v,0)]]:items
  return <Card title={title} className="wa-donutcard" action={link&&<More onClick={link}/>}>
    {!total?<Empty/>:<div className="wa-donut-layout">
      <div className="wa-donut">
        <svg viewBox="0 0 124 124" aria-hidden="true">
          {parts.map(([label,n],i)=>{
            const start=parts.slice(0,i).reduce((s,[,v])=>s+v,0)*100/total
            return <circle key={label} cx="62" cy="62" r="53" fill="none" stroke={palette[i]} strokeWidth="15" pathLength="100"
              strokeDasharray={Math.max(.01,100*n/total-(parts.length>1?.55:0))+' 100'} strokeDashoffset={-start} transform="rotate(-90 62 62)"/>
          })}
        </svg>
        <div><b>{fmt(total)}</b><small>{center}</small></div>
      </div>
      <div className="wa-key">{parts.map(([name,v],i)=><div key={name}><i style={{background:palette[i]}}/>
        <span>{name}</span><b>{fmt(v)}</b><small>{pct(v,total)}</small></div>)}</div>
    </div>}
  </Card>
}
