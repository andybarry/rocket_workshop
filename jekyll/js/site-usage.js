---
layout: null
---
/* Only included in explicitly enabled builds, on public information pages. */
(function () {
  'use strict'
  const pages = {{ site.data.analytics_pages | jsonify }}
  const page = document.currentScript?.dataset.publicPage
  const path = location.pathname.replace(/\/index\.html$/, '/')
  if (!Object.hasOwn(pages, page) || page !== path || !window.fetch ||
      !['https://stageoneeducation.com','https://www.stageoneeducation.com'].includes(location.origin) ||
      navigator.globalPrivacyControl || navigator.doNotTrack === '1') return

  const exclusionKey = 'stageone:exclude-browser'
  function excluded() {
    try { return localStorage.getItem(exclusionKey) === '1' }
    catch { return false } // Keep the counter independent of storage availability.
  }
  if (excluded()) return
  // Stop already-open tabs too. Only a new page view can resume measurement.
  let stopped = false
  addEventListener('storage', event => {
    if (event.key === exclusionKey && event.newValue === '1') stopped = true
  })
  addEventListener('pageshow', event => {
    if (event.persisted && excluded()) stopped = true
  })

  function send(kind, fields) {
    if (stopped) return
    try {
      fetch('https://stageone-analytics.rkipp.workers.dev/events', {
        method:'POST', credentials:'omit', referrerPolicy:'no-referrer', keepalive:true,
        mode:'cors', priority:'low', body:JSON.stringify({page, kind, ...fields})
      }).catch(() => {})
    } catch { /* A blocked counter must never interrupt the website. */ }
  }

  function source() {
    if (!document.referrer) return 'Direct or unknown'
    let host
    try { host = new URL(document.referrer).hostname } catch { return 'Direct or unknown' }
    if (/(^|\.)stageoneeducation\.com$/.test(host)) return 'Internal'
    if (/(^|\.)google\.[a-z.]{2,8}$/.test(host)) return 'Google'
    for (const site of ['Bing','LinkedIn','Instagram','Facebook','DuckDuckGo']) {
      if (('.'+host).endsWith('.'+site.toLowerCase()+'.com')) return site
    }
    return 'Other websites'
  }

  function start() {
    const started = performance.now()
    const language = () => document.documentElement.lang.split('-')[0].toLowerCase()
    send('view',{source:source(),language:language(),screen:innerWidth<600?0:innerWidth<1000?1:innerWidth<1440?2:3})
    let deepest = 0, finished = false, nextSample = 0
    function depth() {
      const now = performance.now()
      if (now < nextSample || deepest === 4) return
      nextSample = now + 200
      const height = document.documentElement.scrollHeight
      if (height) deepest=Math.max(deepest,Math.min(4,Math.floor(4*(scrollY+innerHeight+1)/height)))
    }
    depth()
    addEventListener('scroll',depth,{passive:true})
    function finish() {
      if (finished) return
      finished = true
      removeEventListener('scroll',depth)
      const seconds = (performance.now()-started)/1000
      send('timing',{duration:seconds<30?0:seconds<120?1:2,depth:deepest})
    }
    document.addEventListener('visibilitychange',()=>{if(document.hidden)finish()})
    addEventListener('pagehide',finish,{once:true})

    const startedForms=new Set()
    document.addEventListener('input',event=>{
      const form=event.target.closest?.('form')
      if (!form || startedForms.has(form)) return
      const which=form.matches('[data-plan-workshop-form]')?'plan':form.matches('[data-contact-email-form]')?'contact':null
      if (which) {
        startedForms.add(form)
        send('form',{which,action:'Started'})
      }
    },{capture:true,passive:true})
    document.addEventListener('stageone:plan-accepted',()=>send('form',{which:'plan',action:'Accepted'}))

    document.addEventListener('click',event=>{
      const el=event.target.closest?.('a,button,[data-contact-email-open],[data-plan-workshop-open]')
      if (!el || el.closest('form')) return
      const place=el.closest('[role="dialog"]')?'Dialog':el.closest('footer')?'Footer':el.closest('header,nav')?'Header':'Page body'
      let action
      if(el.matches('[data-contact-email-open]')) action='Contact Us'
      else if(el.matches('[data-plan-workshop-open]')) action='Plan a Workshop'
      else if(el.matches('[data-contact-email-copy]')) action='Copy email'
      else if(el.matches('a[href]')) {
        let url
        try { url=new URL(el.href,location.href) } catch { return }
        if(url.origin===location.origin && Object.hasOwn(pages,url.pathname)) {
          send('click',{place,target:url.pathname})
          return
        }
        if(url.hostname==='calendly.com') action='Schedule a demo'
        else if(url.protocol==='mailto:') action='Email'
        else if(url.origin===location.origin && url.hash) action='Section link'
        else action='Other link'
      } else if(el.closest('.participants-feedback')) action='Feedback controls'
      else action='Other button'
      send('click',{place,action})
    },{capture:true,passive:true})

    if (window.MutationObserver) {
      const observe=(element,attribute,callback)=>{
        if(element) new MutationObserver(callback).observe(element,{attributes:true,attributeFilter:[attribute]})
      }
      observe(document.documentElement,'lang',()=>send('language',{language:language()}))
      for(const [selector,which,action] of [
        ['[data-contact-email-success]','contact','Accepted'],
        ['[data-contact-email-status]','contact','Failed'],
        ['[data-plan-workshop-status]','plan','Failed']
      ]) document.querySelectorAll(selector).forEach(el=>observe(el,'hidden',()=>{
        if(!el.hidden)send('form',{which,action})
      }))
    }
    if (window.IntersectionObserver) {
      const seen=new Set()
      const observer=new IntersectionObserver(entries=>{
        for(const entry of entries) {
          if(!entry.isIntersecting)continue
          const section=entry.target.id==='workshop-finder'?'Find Your Workshop':
            entry.target.matches('.participants-feedback')?'Feedback':'Workshops'
          if(!seen.has(section))send('section',{section})
          seen.add(section)
          observer.unobserve(entry.target)
        }
      })
      document.querySelectorAll('#workshop-finder,.participants-feedback,#workshops').forEach(el=>observer.observe(el))
    }

    // Sample one in ten navigations. Only a speed range leaves the browser.
    if (Math.random()<.1) {
      const sample=()=>setTimeout(()=>{
        const ms=performance.getEntriesByType('navigation')[0]?.loadEventEnd
        if (ms>0) send('speed',{bucket:ms<1000?0:ms<2500?1:ms<=4000?2:3})
      },0)
      if(document.readyState==='complete')sample()
      else addEventListener('load',sample,{once:true})
    }
  }
  const launch=()=>{
    if(document.hidden)return
    document.removeEventListener('visibilitychange',launch)
    start()
  }
  if(document.hidden)document.addEventListener('visibilitychange',launch)
  else launch()
})()
