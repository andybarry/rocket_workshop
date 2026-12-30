import { Fragment, lazy, Suspense, useEffect, useRef, useState } from 'react'
import {
  Activity, ArrowLeft, ArrowUp, ArrowUpRight, BarChart3, CalendarDays, ChevronDown,
  Download, FileText, Globe2, GraduationCap, LayoutGrid, List, Mail,
  MapPin, MonitorSmartphone, MousePointerClick, PanelLeftClose, PanelLeftOpen, RefreshCw, Server, Share2
} from 'lucide-react'
import FeedbackHeader from '../FeedbackHeader'
import EmailReportButton from '../EmailReportButton'
import BrowserPreference from './BrowserPreference'
import DestinationTrend from './DestinationTrend'
import { Bars, Card, DetailTrend, Donut, Empty, Ranking, Stats, Trend } from './Charts'
import { count, dateLabel, downloadReport, fmt, easternDay, dailyAudience, dailyQuotas, estimateNote, labels, pageAudience, periodZone, pct, previousRange, rangeFor, shift, storageLimitMB, totals, validateReport } from './report'
import './dashboard.css'

const RegionMap=lazy(()=>import('./RegionMap'))
const sections=[
  ['Destinations',MapPin],['Pages',FileText],['Workshops',GraduationCap],['Inquiries',Mail],
  ['Engagement',MousePointerClick],['Traffic sources',Share2],['Geography',Globe2],
  ['Devices',MonitorSmartphone],['Website health',Activity],['System health',Server]
]
const reports=[['Overview',LayoutGrid],...sections]
const sectionId=name=>'wa-'+name.toLowerCase().replaceAll(' ','-')
const periods=[['1','Today'],['yesterday','Yesterday'],['week','This week'],['7','Last 7 days'],['30','Last 30 days'],
  ['90','Last 90 days'],['180','Last 180 days'],['year','This year'],['365','Last 12 months'],['custom','Custom dates']]
const blue='#2a70c9',green='#0d9488',purple='#825ac1'
const stamp=value=>new Date(value).toLocaleString('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZone:'America/New_York'})+' ET'
const rangeLabel=({from,to})=>from===to?dateLabel(to,true):dateLabel(from,from.slice(0,4)!==to.slice(0,4))+' – '+dateLabel(to,true)
const message='Unable to refresh the report. Feedback and public pages are unaffected.'

function ReportSidebar({active,select}){
  const [collapsed,setCollapsed]=useState(false)
  const Toggle=collapsed?PanelLeftOpen:PanelLeftClose
  const action=collapsed?'Expand sidebar':'Collapse sidebar'
  return <nav className="wa-nav" aria-label="Analytics reports" data-collapsed={collapsed}>
    <div className="wa-nav-head">
      <span>Reports</span>
      <button type="button" title={action} aria-label={action} aria-expanded={!collapsed}
        onClick={()=>setCollapsed(!collapsed)}><Toggle size={17} aria-hidden="true"/></button>
    </div>
    {reports.map(item=>{
      const [name,Icon]=item
      return <Fragment key={name}>
        {name==='Devices'&&<div className="wa-nav-divider"><span>Technology</span></div>}
        <button type="button" className="wa-nav-item" onClick={()=>select(name)} aria-label={name}
          title={collapsed?name:undefined} aria-current={active===name?'page':undefined}>
          <Icon size={17} aria-hidden="true"/><span>{name}</span>
        </button>
      </Fragment>
    })}
  </nav>
}

function DateFilter({value,range,change}){
  const [custom,open]=useState(false)
  const [draft,set]=useState(range)
  const today=easternDay(Date.now())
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

function PageViewers({data}) {
  const pages=pageAudience(data.series)
  const [choice,choose]=useState('')
  const measured=pages.filter(p=>p.viewers!=null)
  const selected=measured.find(p=>p.name===choice)||measured[0]
  const partial=pages.some(p=>p.measured!==p.views)
  const buckets=['Once','Twice','3 times','4+ times']
  return <>
    <Card className="wa-wide" title="Page views and repeat activity"
      sub="Viewers are estimated separately for each page each day. A repeat view is another load of the same page that day.">
      <div className="wa-table wa-audience" tabIndex={0} role="region" aria-label="Daily viewer breakdown">
        <table>
          <thead><tr>{['Page','All views','Est. viewers','Repeat views','Views per viewer',...buckets,...(partial?['Views with estimates']:[])].map(label=>
            <th key={label} scope="col">{label}</th>)}</tr></thead>
          <tbody>{pages.map(p=><tr key={p.name}>
            <th scope="row">{p.name}</th><td>{fmt(p.views)}</td><td>{fmt(p.viewers)}</td>
            <td>{fmt(p.repeats)}</td><td>{fmt(p.average)}</td>
            {p.buckets.map((n,i)=><td key={i}>{p.viewers?fmt(n):'—'}</td>)}
            {partial&&<td>{fmt(p.measured)}</td>}
          </tr>)}</tbody>
        </table>
      </div>
      <div className="wa-smallpages">
        <div><span>Page</span><span>Views</span><span>Viewers</span><span>Repeats</span></div>
        {pages.map(p=><details key={p.name}>
          <summary><span>{p.name}</span><b>{fmt(p.views)}</b><b>{fmt(p.viewers)}</b><b>{fmt(p.repeats)}</b></summary>
          {p.viewers?<div className="wa-info">
            <div>Views per viewer<b>{fmt(p.average)}</b></div>
            <div>Views with estimates<b>{fmt(p.measured)}</b></div>
            {p.buckets.map((n,i)=><div key={i}>{buckets[i]}<b>{fmt(n)}</b></div>)}
          </div>:<p className="wa-note">No estimate for this page.</p>}
        </details>)}
      </div>
      {partial&&<p className="wa-note">Dashes indicate unavailable estimates. Repeat views and averages use only views with estimates.</p>}
      <p className="wa-note">Daily counts are added across dates. A visitor can appear on several pages. {estimateNote}</p>
    </Card>
    <Card title="Views per daily viewer" sub="Each estimated viewer falls into one group per page per day.">
      {selected?<><select className="wa-select wa-viewer-select" aria-label="Viewer breakdown for page" value={selected.name} onChange={e=>choose(e.target.value)}>
        {measured.map(p=><option key={p.name}>{p.name}</option>)}
      </select>
      <Bars ordered color={blue} values={Object.fromEntries(buckets.map((b,i)=>[b,selected.buckets[i]]))} base={selected.viewers}/>
      </>:<Empty>Viewer estimates are unavailable for these dates.</Empty>}
    </Card>
  </>
}

function ReportingNotes({data,hasData,overview}){
  const [expanded,setExpanded]=useState(false)
  const {startDay,transition,partial}=data
  const notes=[]
  if(startDay && data.from<startDay) notes.push('Eastern reporting begins '+dateLabel(startDay,true)+'. Earlier days use UTC and have no visitor estimates.')
  if(transition) {
    const counts=[
      [transition.views,'page view','page views'],[transition.clicks,'click','clicks'],
      [transition.engaged,'view of 30s+','views of 30s+'],[transition.inquiries,'inquiry','inquiries']
    ].map(([n,one,many])=>fmt(n)+' '+(n===1?one:many))
    notes.push('On '+dateLabel(startDay,true)+', activity between midnight UTC and midnight Eastern was recorded separately from daily totals. '+counts.join(' · ')+'.')
  }
  if(partial && hasData) notes.push('Some dates have incomplete coverage. Gaps in the charts indicate missing data.')
  const {days}=dailyAudience(data.series)
  return <div className="wa-report-meta">
    {overview&&hasData&&<span>{data.previous.some(r=>!r.missing)?
      'Compared with '+rangeLabel(previousRange(data)):'No previous period available'} · Select a total for a larger chart</span>}
    <button type="button" aria-expanded={expanded} aria-controls="wa-report-notes" onClick={()=>setExpanded(!expanded)}>
      {hasData&&(partial||days<data.series.length)&&<b>Partial data</b>}Reporting notes<ChevronDown size={14}/>
    </button>
    <div className="wa-report-notes" id="wa-report-notes" hidden={!expanded}>
      <p>Visitor estimates are available for {days} of {data.series.length} {data.series.length===1?'day':'days'}.
        {data.series.length>1&&' Returning visitors count once each day they visit.'} {estimateNote}</p>
      {notes.map(note=><p key={note}>{note}</p>)}
    </div>
  </div>
}

function ReportPanels({data,section,go,focused=false}){
  const groups=data.groups, {views,inquiries}=totals(data.series)
  const unmeasured=[]
  const rank=(name,options={})=>{
    if(section!=='Overview'&&!Object.keys(groups[name]||{}).length){
      unmeasured.push(options.title||labels[name])
      return null
    }
    return <Ranking key={name} groups={groups} name={name} {...options}/>
  }
  const list=(...keys)=>keys.map((key,i)=>rank(key,{color:[blue,green,purple,'#ed5737'][i%4]}))
  const report=(...items)=><div className="wa-panels wa-details-grid">
    {items.map((item,i)=><Fragment key={i}>{item}</Fragment>)}
    {!!unmeasured.length&&<p className="wa-unmeasured wa-wide">No measurements this period · {unmeasured.join(' · ')}</p>}
  </div>
  switch(section){
    case 'Overview':return <>
      <div className="wa-panels wa-overview-trends wa-highlight">
        {['visitors','views','inquiries'].map(metric=><Trend key={metric} data={data} metric={metric} compact/>)}
        <Donut values={groups.devices} title="Device breakdown" link={()=>go('Devices')}/>
        {rank('pages',{title:'Top pages',limit:5,link:()=>go('Pages'),base:views,color:blue})}
        <Card title="Recent page views" sub="Rolling windows, independent of the date filter.">
          {data.recent?<Bars ordered values={Object.fromEntries([5,15,30].map(m=>['Last '+m+' minutes',data.recent[m]]))}/>:<Empty/>}
          {data.recent&&<p className="wa-note">As of {stamp(data.recentUpdated||data.updated)}. Repeat views are counted.</p>}
        </Card>
      </div></>
    case 'Pages':return report(focused&&<Trend data={data} metric="visitors" compact/>,focused&&<Trend data={data} metric="views" compact/>,
      <PageViewers data={data}/>,<DetailTrend data={data} group="pages" filterLabel="Page"/>,
      rank('pages',{title:'All page views',color:blue}),rank('weekdays',{ordered:true,color:green}),
      rank('hours',{ordered:true,color:blue,sub:periodZone(data)+' time'}),rank('paths',{color:purple}))
    case 'Workshops':return report(<DetailTrend data={data} group="workshopViews" filterLabel="Workshop"/>,rank('workshopViews',{color:green}),
      ...list('workshops','workshopPlans','participants','programs'))
    case 'Destinations':return <>
      <DestinationTrend data={data}/>
      {report(rank('locations'),rank('locationInterest',{color:green,sub:'Workshop links selected on a location page.'}))}
    </>
    case 'Geography':return report(<Suspense fallback={<Empty>Loading map…</Empty>}><RegionMap groups={groups}/></Suspense>,
      <Donut title="Domestic and international" values={groups.regions}/>,
      rank('cities',{sub:'Approximate location, grouped across the website.',color:blue}))
    case 'Engagement':return report(<Trend data={data} metric="clicks" compact/>,<Trend data={data} metric="engaged" compact/>,
      <Donut title="Initial time in view" values={groups.time} center="timed views"/>,
      rank('depth',{ordered:true,base:views,color:blue,sub:'Share of all views reaching each point.'}),
      rank('sections',{base:views,color:green}),...list('interactions','languageChanges','placement','navigation'),
      <Card title="Timing coverage"><p className="wa-big">{pct(count(groups.time),views)}</p>
        <p className="wa-note">{fmt(count(groups.time))} of {fmt(views)} views supplied timing. Time ends at the first tab switch or exit. It does not measure reading.</p></Card>)
    case 'Inquiries':return report(
      focused&&<Trend data={data} metric="inquiries" compact/>,
      ...['plan','contact'].map((key,i)=>rank(key,{ordered:true,color:i?green:blue,sub:
        'Accepted per 100 starts · '+pct(groups[key]?.Accepted||0,groups[key]?.Started)+' (estimate)'})),
      rank('leads',{color:purple,sub:views?(inquiries*100/views).toFixed(2)+' recorded planning inquiries per 100 page views.':'No page views measured.'}),
      rank('scheduling',{sub:'Scheduling clicks do not confirm bookings.'}),...list('failures','workshopInquiries'))
    case 'Traffic sources':return report(rank('sources',{base:views,color:blue,sub:'Where known. A missing referrer is grouped with direct visits.'}),
      <Card title="Google Search" sub="Separate Search Console report">
        {data.search?<div className="wa-info">{[['Impressions',fmt(data.search.impressions)],['Clicks',fmt(data.search.clicks)],
          ['Click-through rate',pct(data.search.clicks,data.search.impressions)],['Average position',fmt(data.search.position)]].map(([k,v])=><div key={k}>{k}<b>{v}</b></div>)}</div>:
          <Empty>Search Console is not connected. The other reports are independent of Google.</Empty>}</Card>,
      ...(data.search?[rank('terms',{color:green})]:[]))
    case 'Devices':return report(focused&&<Donut values={groups.devices} title="Device breakdown"/>,
      <DetailTrend data={data} group="devices" filterLabel="Device"/>,
      ...list('browsers','systems','screens','languages'))
    case 'Website health':return report(rank('speed',{ordered:true,sub:'Browser load time · '+fmt(count(groups.speed))+' samples'}),
      rank('slow',{sub:'Page loads over four seconds.',color:purple}),
      ...['mobileLoad','desktopLoad','response','stability'].map((key,i)=>rank(key,{ordered:true,color:i%2?green:blue})),
      rank('errors',{color:blue}))
    case 'System health':return report(
      <Card title="Monthly archive" className="wa-wide" sub="Daily detail is kept for up to five years. Visitor totals sum the daily estimates for measured days only.">
        <div className="wa-info">
          <div>Last archive check<b>{data.archive?.checked?stamp(data.archive.checked):'Awaiting first check'}</b></div>
          <div>Months archived<b>{fmt(data.archive?.months.length)}</b></div>
        </div>
        {!!data.archive?.months.length&&<div className="wa-table"><table>
          <thead><tr><th>Month</th><th>Days</th><th>Incomplete days</th><th>Days with estimates</th><th>Est. visitors</th><th>Views</th><th>Clicks</th><th>Views of 30s+</th><th>Inquiries</th></tr></thead>
          <tbody>{data.archive.months.map(row=><tr key={row.month}><td>{row.month}</td>
            {['days','incomplete','measured_days','visitors','views','clicks','engaged','inquiries'].map(k=><td key={k}>{fmt(row[k])}</td>)}
          </tr>)}</tbody>
        </table></div>}
      </Card>,
      <Card title="Daily usage" sub="Account estimates · resets at midnight UTC">
        <Quota usage={data.usage} items={dailyQuotas}/>
      </Card>,
      <Card title="Storage" sub="Analytics database">
        <Quota usage={data.storage?(data.storage.bytes!=null?{megabytes:data.storage.bytes/1e6}:{}):data.usage} items={[['megabytes','Storage in MB',storageLimitMB]]}/>
        <p className="wa-note">{data.storage?.checked&&'Checked '+stamp(data.storage.checked)+'. '}
          {data.storage?.paused?'Archiving paused. '+data.storage.paused:data.storage?.active?'Summarizing older months toward 80%.':
          data.storage?.enabled?'At 90%, older months are summarized toward 80%.':'Early archiving is off.'}</p>
      </Card>,
      <Card title="Report status" className="wa-wide">
        <div className="wa-info"><div>Source<b>{data.sample?'Sample data':'Stage One counter'}</b></div>
          <div>Report generated<b>{stamp(data.updated)}</b></div>
          <div>Usage checked<b>{data.usage?.updated?stamp(data.usage.updated):data.sample?'Sample only':'Unavailable'}</b></div>
          <div>Visitor estimates<b>{data.sample?'Sample only':data.estimatesEnabled?'On':'Off'}</b></div>
          <div>Scheduled email<b>{data.sample?'Sample only':data.mail?.enabled?'On':'Off'}</b></div>
          <div>Pending emails<b>{fmt(data.mail?.pending)}</b></div>
          {!!data.mail?.failed&&<div>Unsent emails requiring review<b>{fmt(data.mail.failed)}</b></div>}
          <div>Eastern reporting starts<b>{data.startDay?dateLabel(data.startDay,true):'Pending'}</b></div>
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
  const [active,setActive]=useState('Overview')
  const overview=active==='Overview'
  const [dates,setDates]=useState({value:'30',range:rangeFor('30')})
  const [refresh,update]=useState(0)
  const [state,setState]=useState({loading:true})
  const scroll=useRef(null)
  const {range,value}=dates
  const {loading,error}=state
  const data=state.data?.from===range.from&&state.data.to===range.to?state.data:null
  const hasData=data?.series.some(row=>!row.missing)
  const visibleSections=hasData?sections:sections.filter(([name])=>name==='System health')
  const selectReport=name=>{
    setActive(name)
    scroll.current?.scrollTo(0,0)
  }
  const go=name=>{
    const main=scroll.current
    const heading=document.getElementById(sectionId(name))
    if(!main||!heading)return
    heading.focus({preventScroll:true})
    const toolbar=main.querySelector('.wa-toolbar')
    const offset=getComputedStyle(toolbar).position==='sticky'?toolbar.offsetHeight:0
    const top=main.scrollTop+heading.getBoundingClientRect().top-main.getBoundingClientRect().top-offset-14
    main.scrollTo(0,name==='Overview'?0:top)
  }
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
      {!preview && sessionId && <EmailReportButton kind="analytics" sessionId={sessionId} range={range}
        dateLabel={rangeLabel(range)} disabled={loading || !data || !!error || data.sample}/>}
      <button type="button" className="analytics-entry" onClick={onBack}>
        <ArrowLeft size={14} aria-hidden="true"/>Back to Feedback
      </button>
    </FeedbackHeader>
    <div className="wa-dashboard">
      <ReportSidebar active={active} select={selectReport}/>
      <main ref={scroll} className="wa-main">
        <div className="wa-body">
          <div className="wa-toolbar"><div>
            <div className="wa-titlerow"><h1 id={sectionId(active)} tabIndex={-1} aria-live="polite">{active}</h1>{preview&&<span className="wa-demo">Sample data</span>}</div>
            <p><span className="wa-site-name">stageoneeducation.com</span>{rangeLabel(range)} · {data?periodZone(data):"Eastern"}</p>
          </div>
          <div className="wa-controls">
            {overview&&data&&<label className="wa-button wa-jump"><List size={16}/><select aria-label="Jump to section" value="" onChange={e=>go(e.target.value)}>
              <option value="" disabled>Jump to</option>
              <option>Overview</option>
              {visibleSections.map(([name])=><option key={name}>{name}</option>)}
            </select><ChevronDown size={14}/></label>}
            {!overview&&<button type="button" className="wa-button" onClick={()=>selectReport('Overview')}>
              <ArrowLeft size={15} aria-hidden="true"/>Overview
            </button>}
            <DateFilter value={value} range={range} change={(v,r)=>{scroll.current?.scrollTo(0,0);setDates({value:v,range:r})}}/>
            <button className="wa-button" disabled={loading} title="Refresh" aria-label="Refresh" onClick={()=>{
              if(value==='custom')update(x=>x+1)
              else setDates({value,range:rangeFor(value)})
            }}><RefreshCw size={15}/></button>
            <button className="wa-button accent" onClick={()=>downloadReport(data)} disabled={!data||!!loading}><Download size={16}/>Export CSV</button>
          </div></div>
          <label className="wa-mobile-filter">Show
            <select aria-label="Filter reports" value={active} onChange={e=>selectReport(e.target.value)}>
              {reports.map(([name])=><option value={name} key={name}>{name==='Overview'?'Overview · All reports':name}</option>)}
            </select>
          </label>
          <div hidden={!overview}><BrowserPreference sessionId={sessionId} preview={preview}/></div>
          {loading&&<p role="status" className="wa-status">Loading report…</p>}
          {state.unconfigured&&!loading&&<section className="wa-card wa-connect" role="status">
            <span><BarChart3 size={26}/></span>
            <h2>The Stage One counter is not connected yet</h2>
            <p>Live reports will appear here when the counter is connected. Your existing Google Analytics setup is unchanged.</p>
            {import.meta.env.DEV&&<a className="wa-button accent" href="/analytics-preview.html">
              Preview with sample data <ArrowUpRight size={16}/></a>}
          </section>}
          {error&&<div role="alert" className="wa-status">{error} {data&&'Showing the last available report from '+stamp(data.updated)+'.'}</div>}
          {overview&&hasData&&<Stats data={data}/>}
          {data&&(overview||data.partial||data.transition)&&<ReportingNotes key={data.from+data.to} data={data} hasData={hasData} overview={overview}/>}
          {overview&&hasData&&<ReportPanels key={'panels'+data.from+data.to} data={data} section="Overview" go={go}/>}
          {data&&!hasData&&active!=='System health'&&
            <section className="wa-card wa-connect" role="status">
              <span><BarChart3 size={26}/></span>
              <h2>Reporting database connected</h2>
              <p>No recorded views are available for this date range. The charts will appear when the first daily totals arrive.</p>
              {import.meta.env.DEV&&<a className="wa-button accent" href="/analytics-preview.html">
                Preview with sample data <ArrowUpRight size={16}/></a>}
            </section>}
          {data&&visibleSections.map(item=>{
            const [name,Icon]=item
            const focused=active===name
            return <section className={focused?'wa-focused':'wa-section'} hidden={!overview&&!focused}
              key={name+data.from+data.to} aria-labelledby={sectionId(name)}>
              {!focused&&<div className="wa-section-heading">
                <h2 id={sectionId(name)} tabIndex={-1}><Icon size={20} aria-hidden="true"/>{name}</h2>
                <button type="button" onClick={()=>go('Overview')}><ArrowUp size={14}/>Back to top</button>
              </div>}
              <ReportPanels data={data} section={name} go={go} focused={focused}/>
            </section>
          })}
          {data&&<footer className="wa-foot">{currentLabel} · {data.sample?'For layout review only. No live activity is shown.':'Counts include repeat activity. Blocked requests may be missing.'}</footer>}
        </div>
      </main>
    </div>
  </div>
}
