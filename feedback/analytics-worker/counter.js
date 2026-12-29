// Public measurement is opt-in. All stored labels come from known categories.
// Never persist an event, request body, URL, user agent, IP or session identifier.
import { reportingClock, startDay, visitorCounters } from './audience.js'
import pages from '../../jekyll/_data/analytics_pages.json' with { type:'json' }

const origins=['https://stageoneeducation.com','https://www.stageoneeducation.com']
const workshops={
  '/ai-workshop.html':'Artificial Intelligence',
  '/robotics-workshop.html':'Robotics',
  '/rocket-workshop.html':'Mechanical Engineering'
}
const languages={en:'English',es:'Spanish',fr:'French',zh:'Chinese',pt:'Portuguese',de:'German',it:'Italian',ja:'Japanese',ko:'Korean',ar:'Arabic',hi:'Hindi'}
const states='Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|District of Columbia|Florida|Georgia|Hawaii|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|New Hampshire|New Jersey|New Mexico|New York|North Carolina|North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|South Carolina|South Dakota|Tennessee|Texas|Utah|Vermont|Virginia|Washington|West Virginia|Wisconsin|Wyoming'.split('|')
const sources=['Direct or unknown','Internal','Google','Bing','LinkedIn','Instagram','Facebook','DuckDuckGo','Other websites']
const actions=['Contact Us','Plan a Workshop','Copy email','Schedule a demo','Email','Section link','Other link','Feedback controls','Other button']
const delays=['Under 1s','1–2.5s','2.5–4s','Over 4s']
const screenSizes=['Under 600 px','600–999 px','1000–1439 px','1440 px and above']
const durations=['Under 30 seconds','30–119 seconds','2 minutes or longer']
const placements=['Dialog','Footer','Header','Page body']
const exact = (map,key) => typeof key==='string' && Object.hasOwn(map,key) ? map[key] : null
const index = (items,key) => Number.isInteger(key) && key>=0 && key<items.length ? items[key] : null
const location = path=>path.startsWith('/locations/') && path!=='/locations/'
const weekdays=['Sun','Mon','Tue','Wed','Thu','Fri','Sat']
const regions=new Intl.DisplayNames('en',{type:'region',fallback:'none'})

function deviceInfo(agent) {
  const device=/iPad|Tablet|Silk|Android(?!.*Mobile)/i.test(agent)?'Tablet':
    /iPhone|Mobile|Android/i.test(agent)?'Mobile':/Windows|Macintosh|Linux|CrOS/i.test(agent)?'Desktop':'Unknown'
  const browser=/Edg/i.test(agent)?'Edge':/Firefox|FxiOS/i.test(agent)?'Firefox':
    /Chrome|CriOS/i.test(agent)?'Chrome':/Safari/i.test(agent)?'Safari':'Other'
  const system=/Android/i.test(agent)?'Android':/iPhone|iPad/i.test(agent)?'iOS':
    /Windows/i.test(agent)?'Windows':/Macintosh/i.test(agent)?'macOS':/CrOS/i.test(agent)?'ChromeOS':/Linux/i.test(agent)?'Linux':'Other'
  return {device,browser,system}
}

export function summarize(event,request,now,clock=reportingClock(now)) {
  const page=exact(pages,event?.page)
  if (!page) return null
  const workshop=exact(workshops,event.page)
  const groups={}
  const add=(key,label)=>{(groups[key]??={})[label]=1}
  const counts={views:0,clicks:0,engaged:0,inquiries:0,groups}
  const language=exact(languages,event.language)||'Other'
  const {device,browser,system}=deviceInfo(request.headers.get('user-agent')||'')
  switch(event.kind) {
    case 'view': {
      counts.views=1
      add('pages',page)
      if(workshop)add('workshopViews',workshop)
      if(location(event.page))add('locationViews',page)
      add('sources',sources.includes(event.source)?event.source:'Direct or unknown')
      add('hours',clock.hour+':00')
      add('weekdays',weekdays[new Date(clock.day).getUTCDay()])
      add('devices',device)
      add('browsers',browser)
      add('systems',system)
      add('languages',language)
      if(index(screenSizes,event.screen))add('screens',screenSizes[event.screen])
      const code=request.cf?.country
      const country=/^[A-Z]{2}$/.test(code||'')?regions.of(code):null
      if(country && !['XX','ZZ'].includes(code)){
        add('countries',country)
        add('regions',code==='US'?'US':'International')
        if(code==='US' && states.includes(request.cf.region)) add('states',request.cf.region)
      }
      break
    }
    case 'timing':
      if(!index(durations,event.duration)||!Number.isInteger(event.depth)||event.depth<0||event.depth>4)return null
      add('time',durations[event.duration])
      counts.engaged=event.duration>0?1:0
      for(let d=1;d<=event.depth;d++)add('depth',d*25+'%')
      break
    case 'click': {
      if(!placements.includes(event.place))return null
      counts.clicks=1
      add('placement',event.place)
      const target=exact(pages,event.target)
      if(target) {
        add('navigation',target)
        add('paths',page+' → '+target)
        const next=exact(workshops,event.target)
        if(next) {
          add('workshops',next)
          if(location(event.page))add('locationInterest',page+' → '+next)
        } else if(location(event.target))add('locations',target)
        else if(event.target.startsWith('/workshops/')) {
          add(['High School','College','Adult Professional','International Students','Middle School'].includes(target)?'participants':'programs',target)
        }
      } else if(actions.includes(event.action)) {
        const action=event.action
        add('interactions',action)
        if(action==='Contact Us')add('contact','Opened')
        if(action==='Plan a Workshop') {
          add('plan','Opened')
          if(workshop)add('workshopPlans',workshop)
        }
        if(['Schedule a demo','Copy email','Email'].includes(action))add('scheduling',action)
      } else return null
      break
    }
    case 'form': {
      if(!['plan','contact'].includes(event.which)||!['Started','Accepted','Failed'].includes(event.action)) return null
      if(event.action==='Failed')add('failures',event.which==='plan'?'Planning form':'Contact form')
      else add(event.which,event.action)
      if(event.which==='plan'&&event.action==='Accepted') {
        counts.inquiries=1
        add('leads',page)
        if(workshop)add('workshopInquiries',workshop)
      }
      break
    }
    case 'section':
      if(!['Workshops','Feedback','Find Your Workshop'].includes(event.section))return null
      add('sections',event.section)
      break
    case 'language':
      add('interactions','Language changes')
      add('languageChanges',language)
      break
    case 'speed':
      if(!index(delays,event.bucket))return null
      add('speed',delays[event.bucket])
      if(device==='Mobile'||device==='Desktop')add(device==='Mobile'?'mobileLoad':'desktopLoad',delays[event.bucket])
      if(event.bucket===3)add('slow',page)
      break
    default: return null
  }
  return counts
}

// Increment in SQL to prevent lost updates from simultaneous visitors. All JSON
// paths are bound parameters, even though only approved labels are stored.
export function increment(db,counts,now,clock=reportingClock(now),counters=[]) {
  if(clock.transition) {
    return db.prepare(`INSERT INTO website_transition VALUES(?,?,?,?,?)
      ON CONFLICT(start_day) DO UPDATE SET views=views+excluded.views,
      clicks=clicks+excluded.clicks,engaged=engaged+excluded.engaged,
      inquiries=inquiries+excluded.inquiries`).bind(clock.day,counts.views,counts.clicks,counts.engaged,counts.inquiries).run()
  }
  const paths=Object.entries(counts.groups).flatMap(([name,values])=>
    Object.keys(values).map(key=>'$.'+name+'."'+key+'"'))
  const increments=paths.map(()=>'?,coalesce(json_extract(breakdowns,?),0)+1').join(',')
  const sql=`INSERT INTO website_days(day,views,clicks,engaged,inquiries,breakdowns)
    VALUES(?,?,?,?,?,?) ON CONFLICT(day) DO UPDATE SET
    views=views+excluded.views,clicks=clicks+excluded.clicks,engaged=engaged+excluded.engaged,
    inquiries=inquiries+excluded.inquiries,breakdowns=json_set(breakdowns,${increments})`
  const day=db.prepare(sql).bind(clock.day,counts.views,counts.clicks,counts.engaged,
    counts.inquiries,JSON.stringify(counts.groups),...paths.flatMap(p=>[p,p]))
  if(!counts.views)return day.run()

  // Bounded to 30 minute totals, including the current minute.
  const minute=Math.floor(now.getTime()/60000)
  const key='m'+minute%30, path='$.'+key
  const recent=db.prepare(`INSERT INTO website_snapshot(name,as_of,counters) VALUES('recent',?,?)
    ON CONFLICT(name) DO UPDATE SET as_of=max(as_of,excluded.as_of),
    counters=json_set(counters,?,json_array(?,CASE WHEN json_extract(counters,?)=?
    THEN json_extract(counters,?)+1 ELSE 1 END))`).bind(now.toISOString(),JSON.stringify({[key]:[minute,1]}),
    path,minute,path+'[0]',minute,path+'[1]')
  return db.batch([day,recent,...counters])
}

export async function collect(request,env,now=new Date()) {
  const origin=request.headers.get('Origin')
  const headers={'Cache-Control':'no-store',Vary:'Origin'}
  const skip=()=>new Response(null,{status:204,headers})
  if(!origins.includes(origin))return skip()
  headers['Access-Control-Allow-Origin']=origin
  if(request.headers.get('DNT')==='1' || request.headers.get('Sec-GPC')==='1' ||
     request.headers.get('Content-Type')?.split(';')[0]!=='text/plain' ||
     !/^\d{1,3}$/.test(request.headers.get('Content-Length')||'') ||
     /bot\b|spider|crawler|headless/i.test(request.headers.get('User-Agent')||'')) return skip()
  let event
  try { event=await request.json() } catch { return skip() }
  const clock=reportingClock(now,startDay(env))
  const counts=summarize(event,request,now,clock)
  if(counts) {
    let counters=[]
    if (counts.views && clock.eastern) {
      try {
        const categories=deviceInfo(request.headers.get('user-agent')||'')
        counters=await visitorCounters(env,request,clock.day,pages[event.page],categories)
      } catch { /* Keep the view. A coverage mismatch hides the estimate. */ }
    }
    await increment(env.DB,counts,now,clock,counters)
  }
  return skip()
}
