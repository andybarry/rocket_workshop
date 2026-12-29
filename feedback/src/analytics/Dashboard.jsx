import { Fragment, lazy, Suspense, useEffect, useRef, useState } from 'react'
import {
  Activity, ArrowLeft, ArrowUpRight, BarChart3, CalendarDays, ChevronDown,
  Download, FileText, Globe2, GraduationCap, LayoutGrid, Mail,
  MapPin, MonitorSmartphone, MousePointerClick, RefreshCw, Server, Share2
} from 'lucide-react'
import FeedbackHeader from '../FeedbackHeader'
import { Bars, Card, DetailTrend, Donut, Empty, Ranking, Stats, Trend } from './Charts'
import { count, dateLabel, downloadReport, fmt, iso, pct, previousRange, rangeFor, shift, totals, validateReport } from './report'
import './dashboard.css'

const RegionMap=lazy(()=>import('./RegionMap'))
const sections=[
  ['Overview',LayoutGrid],['Pages',FileText],['Workshops',GraduationCap],['Destinations',MapPin],
  ['Geography',Globe2],['Engagement',MousePointerClick],['Inquiries',Mail],
  ['Traffic sources',Share2],['Devices',MonitorSmartphone],['Website health',Activity],['System health',Server]
]
const periods=[['1','Today'],['yesterday','Yesterday'],['week','This week'],['7','Last 7 days'],['30','Last 30 days'],
  ['90','Last 90 days'],['year','This year'],['365','Last 12 months'],['custom','Custom dates']]
const blue='#2a70c9',green='#0d9488',purple='#825ac1'
const stamp=value=>new Date(value).toLocaleString('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZone:'UTC'})+' UTC'
const rangeLabel=({from,to})=>from===to?dateLabel(to,true):dateLabel(from,from.slice(0,4)!==to.slice(0,4))+' – '+dateLabel(to,true)
const message='Unable to refresh the report. Feedback and public pages are unaffected.'

function DateFilter({value,range,change}){
  const [custom,open]=useState(false)
  const [draft,set]=useState(range)
  const today=iso(Date.now())
  return <div className="wa-filter">
    <label className="wa-button"><CalendarDays size={16}/><select aria-label="Date range" value={custom?'custom':value}
      onChange={e=>{
        const v=e.target.value
        open(v==='custom')
        if(v==='custom')set(range)
        else change(v,rangeFor(v))
      }}>
      {periods.map(([v,text])=><option value={v} key={v}>{text}</option>)}
    </select><ChevronDown size={14}/></label>
    {value==='custom'&&!custom&&<button className="wa-button" onClick={()=>{set(range);open(true)}}>Edit</button>}
    {custom&&<form className="wa-dates" onSubmit={e=>{e.preventDefault();change('custom',draft);open(false)}}>
      {['from','to'].map(k=><label key={k}>{k==='from'?'From':'Through'}
        <input type="date" value={draft[k]} min={k==='to'?draft.from:'2000-01-01'} required
          max={k==='to'&&draft.from&&shift(draft.from,1826)<today?shift(draft.from,1826):today}
          onChange={e=>set({...draft,[k]:e.target.value})}/></label>)}
      {draft.from&&draft.to&&draft.to>shift(draft.from,1826)&&<p>Choose a range of five years or less.</p>}
      <div><button type="button" className="wa-button" onClick={()=>open(false)}>Cancel</button>
      <button className="wa-button accent">Apply</button></div>
    </form>}
  </div>
}

function ReportPanels({data,section,go,metric,setMetric}){
  const groups=data.groups, {views,inquiries}=totals(data.series)
  const rank=(name,options={})=><Ranking key={name} groups={groups} name={name} {...options}/>
  const trend=<><Stats data={data} metric={metric} setMetric={setMetric}/>
    <span className="wa-comparison">{data.previous.some(r=>!r.missing)?
      'Compared with '+rangeLabel(previousRange(data)):'No previous period available'} · Select a total to update the chart</span>
    <div className="wa-panels wa-highlight">
      <Trend data={data} metric={metric}/>
      <Donut values={groups.devices} title="Device breakdown" link={()=>go('Devices')}/>
    </div></>
  const list=(...keys)=>keys.map((key,i)=>rank(key,{color:[blue,green,purple,'#ed5737'][i%4]}))
  const report=(...items)=><div className="wa-panels">{items.map((item,i)=>
    <Fragment key={i}>{item}</Fragment>)}</div>
  switch(section){
    case 'Overview':return <>{trend}
      {report(rank('pages',{title:'Top pages',limit:5,link:()=>go('Pages'),base:views,color:blue}),
        rank('workshopViews',{title:'Workshop page views',link:()=>go('Workshops'),color:green}),
        rank('sources',{limit:5,link:()=>go('Traffic sources'),color:purple}),
        <Card title="Recent page views" sub="Rolling windows, independent of the date filter.">
          {data.recent?<Bars ordered values={Object.fromEntries([5,15,30].map(m=>['Last '+m+' minutes',data.recent[m]]))}/>:<Empty/>}
          {data.recent&&<p className="wa-note">As of {stamp(data.recentUpdated||data.updated)}. Repeat views are counted.</p>}
        </Card>)}</>
    case 'Pages':return report(rank('pages',{base:views}),<DetailTrend data={data} group="pages" filterLabel="Page"/>,...list('navigation','paths','placement'),
      rank('weekdays',{ordered:true,color:green}),rank('hours',{ordered:true,color:blue}))
    case 'Workshops':return report(rank('workshopViews',{color:green}),<DetailTrend data={data} group="workshopViews" filterLabel="Workshop"/>,
      ...list('workshops','workshopPlans','workshopInquiries','participants','programs'))
    case 'Destinations':return report(rank('locationViews',{color:blue}),<DetailTrend data={data} group="locationViews" filterLabel="Destination"/>,
      rank('locations'),rank('locationInterest',{color:green,sub:'Workshop links selected on a location page.'}))
    case 'Geography':return report(<Suspense fallback={<Empty>Loading map…</Empty>}><RegionMap groups={groups}/></Suspense>,
      <Donut title="Domestic and international" values={groups.regions}/>,
      rank('cities',{sub:'Approximate location, grouped across the website.',color:blue}))
    case 'Engagement':return report(<Donut title="Initial time in view" values={groups.time} center="timed views"/>,
      rank('depth',{ordered:true,base:views,color:blue,sub:'Share of all views reaching each point.'}),
      rank('sections',{base:views,color:green}),...list('interactions','languageChanges','placement'),
      <Card title="Timing coverage"><p className="wa-big">{pct(count(groups.time),views)}</p>
        <p className="wa-note">{fmt(count(groups.time))} of {fmt(views)} views supplied timing. Time ends at the first tab switch or exit. It does not measure reading.</p></Card>)
    case 'Inquiries':return report(
      ...['plan','contact'].map((key,i)=>rank(key,{ordered:true,color:i?green:blue,sub:
        'Accepted per 100 starts · '+pct(groups[key]?.Accepted||0,groups[key]?.Started)+' (estimate)'})),
      rank('leads',{color:purple,sub:views?(inquiries*100/views).toFixed(2)+' recorded planning inquiries per 100 page views.':'No page views measured.'}),
      rank('scheduling',{sub:'Scheduling clicks do not confirm bookings.'}),...list('failures','workshopInquiries'))
    case 'Traffic sources':return report(rank('sources',{base:views,color:blue,sub:'Where known. A missing referrer is grouped with direct visits.'}),
      <Card title="Google Search" sub="Separate Search Console report">
        {data.search?<div className="wa-info">{[['Impressions',fmt(data.search.impressions)],['Clicks',fmt(data.search.clicks)],
          ['Click-through rate',pct(data.search.clicks,data.search.impressions)],['Average position',fmt(data.search.position)]].map(([k,v])=><div key={k}>{k}<b>{v}</b></div>)}</div>:
          <Empty>Search Console is not connected. The other reports are independent of Google.</Empty>}</Card>,
      ...(data.search?[rank('terms',{color:green})]:[]),rank('paths',{color:purple}))
    case 'Devices':return report(<Donut values={groups.devices} title="Devices"/>,<DetailTrend data={data} group="devices" filterLabel="Device"/>,
      ...list('browsers','systems','screens','languages'))
    case 'Website health':return report(rank('speed',{ordered:true,sub:'Browser load time · '+fmt(count(groups.speed))+' samples'}),
      rank('slow',{sub:'Page loads over four seconds.',color:purple}),
      ...['mobileLoad','desktopLoad','response','stability'].map((key,i)=>rank(key,{ordered:true,color:i%2?green:blue})),
      ...list('errors','failures'))
    case 'System health':return report(
      <Card title="Five-year archive" className="wa-wide" sub="Older days are combined into monthly totals. This archive covers all dates.">
        <div className="wa-info">
          <div>Last archive check<b>{data.archive?.checked?stamp(data.archive.checked):'Awaiting first check'}</b></div>
          <div>Months archived<b>{fmt(data.archive?.months.length)}</b></div>
        </div>
        {!!data.archive?.months.length&&<div className="wa-table"><table>
          <thead><tr><th>Month</th><th>Days</th><th>Incomplete days</th><th>Views</th><th>Clicks</th><th>Views of 30s+</th><th>Inquiries</th></tr></thead>
          <tbody>{data.archive.months.map(row=><tr key={row.month}><td>{row.month}</td>
            {['days','incomplete','views','clicks','engaged','inquiries'].map(k=><td key={k}>{fmt(row[k])}</td>)}
          </tr>)}</tbody>
        </table></div>}
      </Card>,
      <Card title="Daily usage" sub="Account estimates · resets at midnight UTC">
        <Quota usage={data.usage} items={[['requests','Worker requests',100000],['reads','Rows read',5000000],['writes','Rows written',100000]]}/>
      </Card>,
      <Card title="Storage" sub="Analytics database">
        <Quota usage={data.usage} items={[['megabytes','Storage in MB',500]]}/>
        <p className="wa-note">Storage does not reset each day. The dashboard flags 80% usage.</p>
      </Card>,
      <Card title="Report status" className="wa-wide">
        <div className="wa-info"><div>Source<b>{data.sample?'Sample data':'Stage One counter'}</b></div>
          <div>Report generated<b>{stamp(data.updated)}</b></div>
          <div>Usage checked<b>{data.usage?.updated?stamp(data.usage.updated):data.sample?'Sample only':'Unavailable'}</b></div>
          <div>Missing days<b>{data.series.filter(r=>r.missing).length}</b></div></div>
        <p className="wa-note">Usage may lag. Blocked or interrupted requests cannot be recovered. Totals count activity, including repeat visits.</p>
      </Card>)
  }
}
function Quota({usage,items}){
  return <div className="wa-quotas">{items.map(([key,name,limit])=>{
    const value=usage?.[key]
    return <div key={key}><b>{name}</b>{value==null?<p>Usage unavailable</p>:<>
      <p>{fmt(value)} / {fmt(limit)} · {fmt(Math.max(0,limit-value))} remaining</p>
      <progress max={limit} value={value} style={{accentColor:value>=limit*.8?'#cc482d':green}}/>{value>=limit*.8&&<strong>Near capacity</strong>}</>}
    </div>
  })}</div>
}

export default function Dashboard({sessionId,onBack,onLogout,preview=false}){
  const [section,setSection]=useState('Overview')
  const [metric,setMetric]=useState('views')
  const [dates,setDates]=useState({value:'30',range:rangeFor('30')})
  const [refresh,update]=useState(0)
  const [state,setState]=useState({loading:true})
  const scroll=useRef(null)
  const {range,value}=dates
  const {loading,error}=state
  const data=state.data?.from===range.from&&state.data.to===range.to?state.data:null
  const go=name=>{setSection(name);scroll.current?.scrollTo(0,0)}
  useEffect(()=>{
    const controller=new AbortController()
    let done=false
    async function read(){
      setState(s=>({...s,loading:true,error:null}))
      let result
      if(import.meta.env.DEV && preview) {
        const {sampleReport}=await import('./sample')
        result=sampleReport(range)
      } else {
        const response=await fetch('/api/website-analytics?'+new URLSearchParams(range),{
          headers:{Authorization:'Bearer '+sessionId},cache:'no-store',signal:controller.signal
        })
        if(response.status===401||response.status===403){
          if(!done)setState({error:'Administrator access required. Return to Feedback and sign in again.'})
          return
        }
        if(!response.ok){
          const body=await response.json().catch(()=>({}))
          if(body.code==='NOT_CONFIGURED'){
            if(!done)setState({unconfigured:true})
            return
          }
          throw new Error(message)
        }
        result=await response.json()
        if(!validateReport(result,range))throw new Error(message)
        if(result.series.some(row=>row.missing))result.partial=true
      }
      if(!done)setState({data:result})
    }
    read().catch(()=>{if(!done)setState(s=>({data:s.data,error:message}))})
    return ()=>{done=true;controller.abort()}
  },[range,sessionId,refresh,preview])
  const currentLabel=preview?'Sample data':data?'Updated '+stamp(data.updated):'Stage One Education'
  return <div className="app feedback-dashboard">
    <FeedbackHeader title="Website Analytics" onLogout={onLogout}>
      <button type="button" className="analytics-entry" onClick={onBack}>
        <ArrowLeft size={14} aria-hidden="true"/>Back to Feedback
      </button>
    </FeedbackHeader>
    <div className="wa-dashboard">
      <nav className="wa-nav" aria-label="Analytics reports">
        <div className="wa-domain"><span><BarChart3 size={19}/></span><div>Website Analytics<small>stageoneeducation.com</small></div></div>
        {sections.map(([name],i)=>{
          const Icon=sections[i][1]
          return <div key={name}>
          {i===0&&<h3>Reports</h3>}{i===8&&<h3>Technology</h3>}
          <button aria-current={section===name?'page':undefined} onClick={()=>go(name)}><Icon size={17}/>{name}</button>
        </div>})}
      </nav>
      <main ref={scroll} className="wa-main">
        <div className="wa-body">
          <div className="wa-toolbar"><div>
            <div className="wa-titlerow"><h1>{section}</h1>{preview&&<span className="wa-demo">Sample data</span>}</div>
            <p>{rangeLabel(range)} · UTC</p>
          </div>
          <div className="wa-controls">
            <DateFilter value={value} range={range} change={(v,r)=>setDates({value:v,range:r})}/>
            <button className="wa-button" disabled={loading} title="Refresh" aria-label="Refresh" onClick={()=>update(x=>x+1)}><RefreshCw size={15}/></button>
            <button className="wa-button accent" onClick={()=>downloadReport(data)} disabled={!data||!!loading}><Download size={16}/>Export CSV</button>
          </div></div>
          <label className="wa-mobile-nav"><span>Report</span><select aria-label="Report" value={section} onChange={e=>go(e.target.value)}>
            {sections.map(([name])=><option key={name}>{name}</option>)}</select></label>
          {loading&&<p role="status" className="wa-status">Loading report…</p>}
          {state.unconfigured&&!loading&&<section className="wa-card wa-connect" role="status">
            <span><BarChart3 size={26}/></span>
            <h2>The Stage One counter is not connected yet</h2>
            <p>Live reports will appear here when the counter is connected. Your existing Google Analytics setup is unchanged.</p>
            {import.meta.env.DEV&&<a className="wa-button accent" href="/analytics-preview.html">
              Preview with sample data <ArrowUpRight size={16}/></a>}
          </section>}
          {error&&<div role="alert" className="wa-status">{error} {data&&'Showing the last available report from '+stamp(data.updated)+'.'}</div>}
          {data?.partial&&data.series.some(row=>!row.missing)&&<div className="wa-status">Some dates have incomplete coverage. Missing data is shown as a gap.</div>}
          {data&&(data.series.some(row=>!row.missing)||section==='System health'?
            <ReportPanels key={section+data.from+data.to} {...{data,section,go,metric,setMetric}}/>:
            <section className="wa-card wa-connect" role="status">
              <span><BarChart3 size={26}/></span>
              <h2>Reporting database connected</h2>
              <p>No recorded views are available for this date range. The charts will appear when the first daily totals arrive.</p>
              {import.meta.env.DEV&&<a className="wa-button accent" href="/analytics-preview.html">
                Preview with sample data <ArrowUpRight size={16}/></a>}
            </section>)}
          {data&&<footer className="wa-foot">{currentLabel} · {data.sample?'For layout review only. No live activity is shown.':'Counts include repeat activity. Blocked requests may be missing.'}</footer>}
        </div>
      </main>
    </div>
  </div>
}
