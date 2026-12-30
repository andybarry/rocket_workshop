// Imported only by the development preview. No requests, cookies or real records.
import { dayMs, iso, previousRange, totals, trendGroups } from './report.js'

const workshops='Artificial Intelligence|Robotics|Mechanical Engineering'
const cities='Boston|Orlando|New Haven|San Francisco|Washington, DC|Los Angeles|Berkeley|Houston|Atlanta|Ann Arbor|Denver|Other US Cities'
const places=[28,18,14,11,8,7,5,4,3,2,1,1]
const pages='Home|AI Workshop|Robotics Workshop|Mechanical Engineering|Boston|Educational Tours|Orlando|Other pages'

function divide(total,names,weights){
  const sum=weights.reduce((a,b)=>a+b,0)
  let position=0
  return Object.fromEntries(names.split('|').map((name,i)=>{
    const before=Math.round(position*total/sum)
    position+=weights[i]
    return [name,Math.round(position*total/sum)-before]
  }))
}

function days({from,to}) {
  const result = []
  for(let t=Date.parse(from); t<=Date.parse(to); t+=dayMs) {
    const n=t/dayMs
    const noise = k => (Math.sin((n+k)*23.761) * 12345 % 1)
    const views=Math.round(1260+205*Math.sin(n/16)+145*Math.sin(n/3)+noise(1)*160-
      ([0,6].includes(new Date(t).getUTCDay()) ? 245 : 0))
    const devices=divide(views,'Desktop|Mobile|Tablet',[56+8*noise(5),39+7*noise(6),5])
    const locationViews=divide(Math.round(views*.13),cities,places.map((w,i)=>w*(1+.2*noise(i))))
    const pv=divide(views,'Home|AI Workshop|Robotics Workshop|Mechanical Engineering|Educational Tours|Other pages',
      [34,19+5*noise(7),16+4*noise(8),11+3*noise(9),5,15])
    for(const [name,value] of Object.entries(locationViews)){
      pv['Other pages']-=value
      pv[name]=value
    }
    const workshopViews={'Artificial Intelligence':pv['AI Workshop'],Robotics:pv['Robotics Workshop'],'Mechanical Engineering':pv['Mechanical Engineering']}
    const frequency=Object.fromEntries(Object.entries(pv).map(([name,total])=>{
      const b=Math.floor(total*.105),c=Math.floor(total*.042),d=Math.floor(total*.024)
      return [name,[total-b*2-c*3-d*5,b,c,d]]
    }))
    result.push({date:iso(t),views,visitors:Math.round(views*(.46+.04*noise(8))),frequency,groups:{devices,pages:pv,locationViews,workshopViews}, clicks:Math.round(views*(.58+noise(2)*.09)),
      engaged:Math.round(views*(.54+noise(3)*.07)), inquiries:Math.round(views*(.012+noise(4)*.005))})
  }
  return result
}

export function sampleReport(range) {
  const series = days(range), previous = days(previousRange(range))
  const {views:v,clicks:c,engaged:e,inquiries:q} = totals(series)
  const groups = {}
  const n = Math.round
  const split=(key,total,names,weights)=>{groups[key]=divide(total,names,weights)}
  for (const key of trendGroups) {
    groups[key]={}
    for(const row of series) for(const [name,value] of Object.entries(row.groups[key])){
      groups[key][name]=(groups[key][name]||0)+value
    }
  }
  split('navigation',n(.58*c),'Find Your Workshop|AI Workshop|Robotics Workshop|About Us|Public Feedback|Other links',[32,19,16,14,10,9])
  split('paths',n(.32*c),'Home → AI|Home → Robotics|Home → Boston|Boston → Robotics|Home → Mechanical|Educational Tours → AI',[30,22,18,14,12,4])
  split('placement',c,'Page body|Header|Footer|Dialog',[58,25,11,6])
  split('workshops',n(.21*c),workshops,[44,35,21])
  const ws=workshops.split('|')
  split('workshopPlans',q*2,workshops,[51,31,18])
  split('leads',q,pages,[30,23,21,14,6,3,2,1])
  groups.workshopInquiries={[ws[0]]:groups.leads['AI Workshop'],[ws[1]]:groups.leads['Robotics Workshop'],[ws[2]]:groups.leads['Mechanical Engineering']}
  split('locations',n(c*.13),cities,places)
  split('locationInterest',n(c*.058),'Boston → AI|Orlando → Robotics|Boston → Robotics|New Haven → Mechanical|Berkeley → AI',[32,27,18,14,9])
  split('participants',n(.067*c),'High school|Middle school|College and university|International students|Adult / professional',[40,27,17,10,6])
  split('programs',n(.07*c),'Educational tour|School group|Academic program|International student group|College group|Professional group',[37,26,17,12,5,3])
  split('browsers',v,'Chrome|Safari|Edge|Firefox|Other',[49,31,13,5,2])
  split('systems',v,'Windows|iOS|macOS|Android|Other',[33,27,24,14,2])
  split('screens',v,'Under 600 px|600–999 px|1000–1439 px|1440 px and above',[39,6,29,26])
  split('languages',v,'English|Spanish|Portuguese|French|Chinese|Other',[81,8,4,3,2,2])
  split('countries',v,'United States|Canada|United Kingdom|Germany|Brazil|Mexico|India|France|Australia|Spain|China|Japan|Other',[77,6,4,2,2,2,1,1,1,1,1,1,1])
  split('states',groups.countries['United States'],'Massachusetts|California|Florida|New York|Texas|Georgia|Connecticut|Michigan|Pennsylvania|Illinois|Washington|Virginia|Other',[21,19,13,10,9,7,5,4,3,2,2,2,3])
  split('cities',n(.32*v),'Boston|New York|Los Angeles|San Francisco|Orlando|Houston|Toronto|Chicago|London',[26,19,16,10,8,7,6,5,3])
  groups.regions={'US':groups.countries['United States'],'International':v-groups.countries['United States']}
  split('sources',v,'Google|Direct or unknown|Internal|Other websites|Bing|Tour partners|Email|Instagram|LinkedIn|Facebook',[38,20,16,9,5,4,3,2,2,1])
  split('terms',n(.31*v),'stage one education|robotics workshop|boston stem field trips|ai workshops for students|engineering workshop',[42,23,17,10,8])
  groups.time={'Under 30 seconds':n(.91*v)-e,'30–119 seconds':n(.67*e),'2 minutes or longer':e-n(.67*e)}
  groups.depth={'25%':n(.87*v),'50%':n(.69*v),'75%':n(.45*v),'100%':n(.22*v)}
  groups.sections={'Workshops':n(.68*v),'Find Your Workshop':n(.49*v),'Feedback':n(.39*v),'Workshop Venues':n(.24*v)}
  split('interactions',n(.07*c),'Quote opens|Venue photos|Feedback filters|Language changes',[43,31,16,10])
  split('languageChanges',groups.interactions['Language changes'],'Spanish|French|Portuguese|Other',[46,26,18,10])
  groups.plan={'Opened':q*6,'Started':n(q*2.8),'Accepted':q}
  groups.contact={'Opened':q*2,'Started':n(q*1.2),'Accepted':n(q*.52)}
  groups.scheduling={'Demo link clicks':n(q*.7),'Email copy clicks':n(q*.4)}
  groups.failures={'Planning form':n(q*.06),'Contact form':n(q*.04)}
  const speedNames='Under 1s|1–2.5s|2.5–4s|Over 4s', sample=n(.1*v)
  split('speed',sample,speedNames,[35,48,13,4])
  split('mobileLoad',n(.39*sample),speedNames,[21,50,21,8])
  split('desktopLoad',n(.56*sample),speedNames,[46,46,7,1])
  split('slow',groups.speed['Over 4s'],'Home|Robotics Workshop|AI Workshop|Mechanical Engineering',[46,29,18,7])
  split('response',n(.74*sample),'Up to 200 ms|201–500 ms|Over 500 ms',[89,9,2])
  split('stability',sample,'Up to 0.1|0.1–0.25|Over 0.25',[92,6,2])
  split('errors',n(.003*v),'Images|Media|JavaScript',[65,25,10])
  split('hours',v,Array.from({length:24},(_,i)=>String(i).padStart(2,'0')+':00').join('|'),[6,5,4,2,2,1,1,1,1,2,4,5,8,10,12,15,18,17,15,15,13,12,9,7])
  groups.weekdays={Mon:0,Tue:0,Wed:0,Thu:0,Fri:0,Sat:0,Sun:0}
  for(const row of series) groups.weekdays[['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][new Date(row.date).getUTCDay()]]+=row.views
  return {...range,startDay:"2020-01-01",sample:true, series,previous,groups,updated:new Date().toISOString(),
    recent:{5:7,15:21,30:46}, usage:{requests:4625,writes:13210,reads:148900,megabytes:86},
    search:{impressions:n(v*5.6),clicks:n(.31*v),position:8.4}}
}
